import hashlib
import logging
import threading
import time
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from backend.main import app, run_protected_session
from backend.services.jw_client import (
    JwClientError,
    JwSessionExpiredError,
    JwUpstreamError,
)
from backend.session_store import (
    AuthSessionStore,
    ClientSession,
    PendingLoginStore,
)


class FakeRequestsSession:
    def __init__(self) -> None:
        self.closed = False

    def close(self) -> None:
        self.closed = True


class FakeJwClient:
    def __init__(self) -> None:
        self.session = FakeRequestsSession()
        self.login_calls: list[tuple[str, str, str]] = []
        self.login_error: Exception | None = None
        self.list_error: Exception | None = None
        self.list_calls = 0
        self.detail_calls: list[str] = []
        self.preset_calls: list[tuple[str, int]] = []
        self.submit_calls: list[tuple[str, dict[str, str]]] = []

    def fetch_captcha(self) -> str:
        return "captcha-image"

    def login(self, account: str, password: str, captcha: str) -> None:
        self.login_calls.append((account, password, captcha))
        if self.login_error is not None:
            raise self.login_error

    def list_evaluations(self, include_scores: bool = False) -> list[dict]:
        if self.list_error is not None:
            raise self.list_error
        self.list_calls += 1
        return [
            {
                "id": "0",
                "course_name": "匿名课程 A",
                "teacher_name": "匿名教师 A",
                "status": "未评",
            }
        ]

    def get_evaluation_detail(self, course_id: str) -> dict:
        self.detail_calls.append(course_id)
        return {
            "id": course_id,
            "course_name": "匿名课程 A",
            "teacher_name": "匿名教师 A",
            "indicators": [
                {
                    "id": "i1",
                    "title": "师德师风",
                    "options": [
                        {"option_id": "i1-a", "label": "优", "score": 10.0},
                        {"option_id": "i1-b", "label": "良", "score": 8.0},
                    ],
                }
            ],
            "selections": {"i1": "i1-a"},
            "total_score": 10.0,
        }

    def build_preset(self, course_id: str, target_score: int) -> dict:
        self.preset_calls.append((course_id, target_score))
        return {"selections": {"i1": "i1-b"}, "total_score": 8.0}

    def submit_evaluation(
        self,
        course_id: str,
        selections: dict[str, str],
    ) -> str:
        self.submit_calls.append((course_id, selections))
        return "保存成功"


def install_stores(
    monkeypatch,
    clients: list[FakeJwClient],
    now: list[datetime],
) -> tuple[PendingLoginStore, AuthSessionStore]:
    pending = PendingLoginStore(
        clock=lambda: now[0],
        client_factory=lambda: clients.pop(0),
    )
    auth = AuthSessionStore(clock=lambda: now[0])
    monkeypatch.setattr("backend.main.pending_login_store", pending)
    monkeypatch.setattr("backend.main.auth_session_store", auth)
    return pending, auth


def test_auth_store_hashes_token_and_slides_ttl():
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    store = AuthSessionStore(clock=lambda: now[0])
    session = ClientSession(client=client, last_active_at=now[0])

    token, expires_at = store.create(session)

    assert len(token) >= 43
    assert token not in store._sessions
    assert hashlib.sha256(token.encode("utf-8")).hexdigest() in store._sessions
    assert expires_at == now[0] + timedelta(hours=2)
    assert store.get(token) is session

    now[0] += timedelta(hours=1, minutes=59)
    assert store.get(token) is session

    now[0] += timedelta(hours=2)
    assert store.get(token) is None
    assert client.session.closed is True


def test_auth_store_delete_invalidates_token():
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    store = AuthSessionStore(clock=lambda: now[0])
    session = ClientSession(client=client, last_active_at=now[0])
    token, _ = store.create(session)

    assert store.delete(token) is True
    assert store.get(token) is None
    assert client.session.closed is True
    assert store.delete(token) is False


def test_same_session_protected_calls_are_serialized():
    now = datetime(2026, 12, 20, tzinfo=timezone.utc)
    state_lock = threading.Lock()
    active = 0
    max_active = 0

    class SlowClient(FakeJwClient):
        def list_evaluations(self) -> list[dict]:
            nonlocal active, max_active
            with state_lock:
                active += 1
                max_active = max(max_active, active)
            time.sleep(0.03)
            with state_lock:
                active -= 1
            return []

    session = ClientSession(client=SlowClient(), last_active_at=now)

    def worker() -> None:
        run_protected_session(
            "token-same",
            session,
            lambda client: client.list_evaluations(),
        )

    first = threading.Thread(target=worker)
    second = threading.Thread(target=worker)
    first.start()
    second.start()
    first.join()
    second.join()

    assert max_active == 1


def test_different_sessions_can_run_in_parallel():
    now = datetime(2026, 12, 20, tzinfo=timezone.utc)
    barrier = threading.Barrier(2, timeout=1)
    errors: list[Exception] = []

    class BarrierClient(FakeJwClient):
        def list_evaluations(self) -> list[dict]:
            barrier.wait()
            return []

    sessions = [
        ClientSession(client=BarrierClient(), last_active_at=now),
        ClientSession(client=BarrierClient(), last_active_at=now),
    ]

    def worker(session: ClientSession) -> None:
        try:
            run_protected_session(
                f"token-{id(session)}",
                session,
                lambda client: client.list_evaluations(),
            )
        except Exception as error:
            errors.append(error)

    threads = [threading.Thread(target=worker, args=(session,)) for session in sessions]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert errors == []


def test_login_success_moves_pending_session_and_returns_token(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    pending, auth = install_stores(monkeypatch, [client], now)
    login_id, session = pending.create()
    http = TestClient(app)

    response = http.post(
        "/api/auth/login",
        json={
            "login_id": login_id,
            "account": "test-account",
            "password": "test-password",
            "captcha": "ABCD",
        },
    )

    assert response.status_code == 200
    assert response.json()["is_demo"] is False
    token = response.json()["token"]
    assert token
    expires_at = datetime.fromisoformat(
        response.json()["expires_at"].replace("Z", "+00:00")
    )
    assert expires_at == now[0] + timedelta(hours=2)
    assert "cookie" not in response.text.lower()
    assert "test-password" not in response.text
    assert client.login_calls == [("test-account", "test-password", "ABCD")]
    assert pending.get(login_id) is None
    assert auth.get(token) is session
    assert client.session.closed is False


def test_login_failure_keeps_pending_session(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    client.login_error = JwClientError("验证码错误，请刷新后重试")
    pending, auth = install_stores(monkeypatch, [client], now)
    login_id, session = pending.create()
    http = TestClient(app)

    response = http.post(
        "/api/auth/login",
        json={
            "login_id": login_id,
            "account": "test-account",
            "password": "test-password",
            "captcha": "bad",
        },
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "验证码错误，请刷新后重试"
    assert pending.get(login_id) is session
    assert auth._sessions == {}
    assert client.session.closed is False


def test_login_missing_login_id_returns_404(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    install_stores(monkeypatch, [], now)
    http = TestClient(app)

    response = http.post(
        "/api/auth/login",
        json={
            "login_id": "missing",
            "account": "a",
            "password": "p",
            "captcha": "c",
        },
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "登录会话不存在或已过期"


def test_protected_routes_require_valid_bearer_token(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    _, auth = install_stores(monkeypatch, [client], now)
    login_session = ClientSession(client=client, last_active_at=now[0])
    token, _ = auth.create(login_session)
    http = TestClient(app)

    headers = {"Authorization": f"Bearer {token}"}
    assert http.get("/api/evaluations", headers=headers).status_code == 200
    assert client.list_calls == 1
    assert (
        http.get("/api/evaluations/0", headers=headers).json()["id"] == "0"
    )
    assert client.detail_calls == ["0"]
    assert http.post(
        "/api/evaluations/0/preset",
        headers=headers,
        json={"target_score": 8},
    ).json() == {"selections": {"i1": "i1-b"}, "total_score": 8.0}
    assert client.preset_calls == [("0", 8)]
    assert http.post(
        "/api/evaluations/0/submit",
        headers=headers,
        json={"selections": {"i1": "i1-b"}},
    ).json() == {"ok": True, "message": "保存成功"}
    assert client.submit_calls == [("0", {"i1": "i1-b"})]

    for bad_headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": "Basic abc"}):
        response = http.get("/api/evaluations", headers=bad_headers)
        assert response.status_code == 401
        assert response.json()["detail"] == "登录已过期，请重新登录"

    assert client.list_calls == 1


def test_expired_token_returns_401_and_closes_session(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    _, auth = install_stores(monkeypatch, [client], now)
    session = ClientSession(client=client, last_active_at=now[0])
    token, _ = auth.create(session)
    now[0] += timedelta(hours=2)
    http = TestClient(app)

    response = http.get(
        "/api/evaluations",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "登录已过期，请重新登录"
    assert client.list_calls == 0
    assert client.session.closed is True


def test_logout_invalidates_token_and_requires_authentication(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    _, auth = install_stores(monkeypatch, [client], now)
    session = ClientSession(client=client, last_active_at=now[0])
    token, _ = auth.create(session)
    http = TestClient(app)
    headers = {"Authorization": f"Bearer {token}"}

    response = http.post("/api/auth/logout", headers=headers)

    assert response.status_code == 200
    assert response.json() == {"ok": True, "message": "已退出登录"}
    assert client.session.closed is True

    expired = http.get("/api/evaluations", headers=headers)
    assert expired.status_code == 401
    assert expired.json()["detail"] == "登录已过期，请重新登录"
    assert http.post("/api/auth/logout").status_code == 401


def test_auth_flow_from_login_session_to_logout(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    install_stores(monkeypatch, [client], now)
    http = TestClient(app)

    created = http.post("/api/auth/login-sessions")
    assert created.status_code == 201

    logged_in = http.post(
        "/api/auth/login",
        json={
            "login_id": created.json()["login_id"],
            "account": "test-account",
            "password": "test-password",
            "captcha": "ABCD",
        },
    )
    assert logged_in.status_code == 200
    headers = {"Authorization": f"Bearer {logged_in.json()['token']}"}

    listed = http.get("/api/evaluations", headers=headers)
    assert listed.status_code == 200
    assert listed.json()[0]["course_name"] == "匿名课程 A"

    logged_out = http.post("/api/auth/logout", headers=headers)
    assert logged_out.status_code == 200
    assert client.session.closed is True

    expired = http.get("/api/evaluations", headers=headers)
    assert expired.status_code == 401
    assert expired.json()["detail"] == "登录已过期，请重新登录"


def test_jw_session_expired_returns_401_and_deletes_token(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    _, auth = install_stores(monkeypatch, [client], now)
    session = ClientSession(client=client, last_active_at=now[0])
    token, _ = auth.create(session)
    client.list_error = JwSessionExpiredError("登录已过期，请重新登录")
    http = TestClient(app)
    headers = {"Authorization": f"Bearer {token}"}

    response = http.get("/api/evaluations", headers=headers)

    assert response.status_code == 401
    assert response.json()["detail"] == "登录已过期，请重新登录"
    assert auth.get(token) is None
    assert client.session.closed is True

    client.list_error = None
    retry = http.get("/api/evaluations", headers=headers)
    assert retry.status_code == 401
    assert client.list_calls == 0


def test_jw_upstream_error_returns_503_and_keeps_token(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    _, auth = install_stores(monkeypatch, [client], now)
    session = ClientSession(client=client, last_active_at=now[0])
    token, _ = auth.create(session)
    client.list_error = JwUpstreamError("内部详细信息 http://zhjw.qfnu.edu.cn cookie=secret")
    http = TestClient(app)
    headers = {"Authorization": f"Bearer {token}"}

    response = http.get("/api/evaluations", headers=headers)

    assert response.status_code == 503
    assert response.json()["detail"] == "教务系统暂时不可用，请稍后重试"
    assert auth.get(token) is session
    assert client.session.closed is False
    assert "zhjw.qfnu.edu.cn" not in response.text
    assert "cookie=secret" not in response.text
    assert token not in response.text

    client.list_error = None
    assert http.get("/api/evaluations", headers=headers).status_code == 200
    assert client.list_calls == 1


def test_jw_business_error_returns_400_and_keeps_token(monkeypatch):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    _, auth = install_stores(monkeypatch, [client], now)
    session = ClientSession(client=client, last_active_at=now[0])
    token, _ = auth.create(session)
    client.list_error = JwClientError("课程不存在")
    http = TestClient(app)

    response = http.get(
        "/api/evaluations",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "课程不存在"
    assert auth.get(token) is session


def test_unknown_protected_error_is_generic_and_keeps_token(monkeypatch, caplog):
    now = [datetime(2026, 12, 20, tzinfo=timezone.utc)]
    client = FakeJwClient()
    _, auth = install_stores(monkeypatch, [client], now)
    session = ClientSession(client=client, last_active_at=now[0])
    token, _ = auth.create(session)
    client.list_error = RuntimeError(
        "http://zhjw.qfnu.edu.cn cookie=secret token=should-not-leak"
    )
    http = TestClient(app)

    with caplog.at_level(
        logging.ERROR,
        logger="backend.main",
    ):
        response = http.get(
            "/api/evaluations",
            headers={"Authorization": f"Bearer {token}"},
        )

    assert response.status_code == 500
    assert response.json()["detail"] == "服务暂时不可用，请稍后重试"
    assert auth.get(token) is session
    assert "zhjw.qfnu.edu.cn" not in response.text
    assert "cookie=secret" not in response.text
    assert token not in response.text
    assert "protected_operation_unexpected_failure" in caplog.text
    assert "error_type=RuntimeError" in caplog.text
    assert "zhjw.qfnu.edu.cn" not in caplog.text
    assert "cookie=secret" not in caplog.text
    assert "should-not-leak" not in caplog.text
