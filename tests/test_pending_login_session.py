import threading
import time
from datetime import datetime, timedelta, timezone

import pytest
import requests
from fastapi.testclient import TestClient

from backend.main import app
from backend.services.jw_client import JwClientError, JwUpstreamError
from backend.session_store import ClientSession, PendingLoginStore


class FakeRequestsSession:
    def __init__(self) -> None:
        self.closed = False

    def close(self) -> None:
        self.closed = True


class FakeJwClient:
    def __init__(
        self,
        captcha_results: list[str | Exception] | None = None,
    ) -> None:
        self.session = FakeRequestsSession()
        self._captcha_results = iter(captcha_results or ["captcha-1", "captcha-2"])
        self.fetch_calls = 0

    def fetch_captcha(self) -> str:
        self.fetch_calls += 1
        result = next(self._captcha_results)
        if isinstance(result, Exception):
            raise result
        return result


def build_store(
    clients: list[FakeJwClient],
    now: list[datetime],
) -> PendingLoginStore:
    return PendingLoginStore(
        clock=lambda: now[0],
        client_factory=lambda: clients.pop(0),
    )


def test_pending_session_slides_ttl_and_closes_when_expired():
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    store = build_store([client], now)
    login_id, session = store.create()

    now[0] += timedelta(minutes=9)
    assert store.get(login_id) is session

    now[0] += timedelta(minutes=9)
    assert store.get(login_id) is session
    assert client.session.closed is False

    now[0] += timedelta(minutes=10)
    assert store.get(login_id) is None
    assert client.session.closed is True


def test_pending_session_delete_closes_client_session():
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    store = build_store([client], now)
    login_id, _ = store.create()

    assert store.delete(login_id) is True
    assert store.get(login_id) is None
    assert client.session.closed is True
    assert store.delete(login_id) is False


def test_pending_session_lock_serializes_access():
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    store = build_store([client], now)
    _, session = store.create()
    active = 0
    max_active = 0
    state_lock = threading.Lock()

    def worker() -> None:
        nonlocal active, max_active
        with session.lock:
            with state_lock:
                active += 1
                max_active = max(max_active, active)
            time.sleep(0.03)
            with state_lock:
                active -= 1

    first = threading.Thread(target=worker)
    second = threading.Thread(target=worker)
    first.start()
    second.start()
    first.join()
    second.join()

    assert max_active == 1


def test_create_and_refresh_login_session_routes(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient(["captcha-first", "captcha-second"])
    store = build_store([client], now)
    monkeypatch.setattr("backend.main.pending_login_store", store)
    http = TestClient(app)

    created = http.post("/api/auth/login-sessions")

    assert created.status_code == 201
    login_id = created.json()["login_id"]
    assert login_id
    assert created.json()["image_base64"] == "captcha-first"
    assert client.fetch_calls == 1

    refreshed = http.get(f"/api/auth/login-sessions/{login_id}/captcha")

    assert refreshed.status_code == 200
    assert refreshed.json() == {"image_base64": "captcha-second"}
    assert client.fetch_calls == 2


def test_missing_or_expired_login_id_returns_404(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    store = build_store([client], now)
    monkeypatch.setattr("backend.main.pending_login_store", store)
    http = TestClient(app)

    missing = http.get("/api/auth/login-sessions/missing/captcha")
    assert missing.status_code == 404
    assert missing.json()["detail"] == "登录会话不存在或已过期"

    login_id, _ = store.create()
    now[0] += timedelta(minutes=10)
    expired = http.get(f"/api/auth/login-sessions/{login_id}/captcha")

    assert expired.status_code == 404
    assert expired.json()["detail"] == "登录会话不存在或已过期"
    assert client.session.closed is True


@pytest.mark.parametrize(
    ("error", "expected_status", "expected_detail"),
    [
        (JwClientError("验证码获取失败"), 400, "验证码获取失败"),
        (JwUpstreamError("教务系统暂时不可用，请稍后重试"), 503, "教务系统暂时不可用，请稍后重试"),
        (
            requests.HTTPError(
                "404 Client Error: http://zhjw.qfnu.edu.cn cookie=secret"
            ),
            503,
            "教务系统暂时不可用，请稍后重试",
        ),
    ],
)
def test_pending_login_errors_are_mapped_without_leaking_upstream_details(
    monkeypatch,
    error,
    expected_status,
    expected_detail,
):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient([error])
    store = build_store([client], now)
    monkeypatch.setattr("backend.main.pending_login_store", store)
    http = TestClient(app)

    response = http.post("/api/auth/login-sessions")

    assert response.status_code == expected_status
    assert response.json()["detail"] == expected_detail
    assert "zhjw.qfnu.edu.cn" not in response.text
    assert "cookie=secret" not in response.text
    assert client.session.closed is True


def test_failed_creation_removes_pending_session(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient([JwUpstreamError("教务系统暂时不可用，请稍后重试")])
    store = build_store([client], now)
    monkeypatch.setattr("backend.main.pending_login_store", store)
    monkeypatch.setattr(
        "backend.session_store.token_urlsafe",
        lambda _: "fixed-login-id",
    )
    http = TestClient(app)

    response = http.post("/api/auth/login-sessions")

    assert response.status_code == 503
    assert store.get("fixed-login-id") is None
    assert client.session.closed is True


def test_captcha_refresh_holds_session_lock(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient(["captcha"])
    lock_held: list[bool] = []

    class LockProbe:
        def __init__(self) -> None:
            self.held = False

        def __enter__(self):
            self.held = True
            return self

        def __exit__(self, *_args):
            self.held = False

    probe = LockProbe()
    original_fetch = client.fetch_captcha

    def fetch_captcha():
        lock_held.append(probe.held)
        return original_fetch()

    client.fetch_captcha = fetch_captcha
    session = ClientSession(client=client, last_active_at=now[0], lock=probe)

    class StoreProbe:
        def get(self, _login_id):
            return session

    monkeypatch.setattr("backend.main.pending_login_store", StoreProbe())
    http = TestClient(app)

    response = http.get("/api/auth/login-sessions/any/captcha")

    assert response.status_code == 200
    assert lock_held == [True]
