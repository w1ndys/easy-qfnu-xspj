from fastapi.testclient import TestClient

from backend.main import app
from backend.services.jw_client import (
    JwClientError,
    JwSessionExpiredError,
    JwUpstreamError,
)


class FakeClient:
    def __init__(self):
        self.logged_in = False
        self.submitted = False

    def fetch_captcha(self):
        return "data:image/jpeg;base64,abc"

    def login(self, account: str, password: str, captcha: str):
        if captcha == "bad":
            raise JwClientError("验证码错误，请刷新后重试")
        self.logged_in = True

    def list_evaluations(self):
        return [
            {"id": "0", "course_name": "匿名课程 A", "teacher_name": "匿名教师 A", "status": "未评"}
        ]

    def get_evaluation_detail(self, course_id: str):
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

    def build_preset(self, course_id: str, target_score: int):
        return {"selections": {"i1": "i1-b"}, "total_score": 8.0}

    def submit_evaluation(self, course_id: str, selections: dict[str, str]):
        self.submitted = True
        return "保存成功"


class FakeStore:
    def __init__(self):
        self.sessions = {}
        self.next_client = FakeClient()

    def create(self):
        session_id = "session-1"
        self.sessions[session_id] = {
            "client": self.next_client,
            "logged_in": False,
        }
        return session_id

    def get(self, session_id: str):
        return self.sessions.get(session_id)


def install_fake_store(monkeypatch):
    fake_store = FakeStore()
    monkeypatch.setattr("backend.main.store", fake_store)
    return fake_store


def test_missing_session_returns_404(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)

    response = client.get("/api/sessions/missing/evaluations")

    assert response.status_code == 404
    assert response.json()["detail"] == "会话不存在或已过期"


def test_unlogged_session_returns_401(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]

    response = client.get(f"/api/sessions/{session_id}/evaluations")

    assert response.status_code == 401
    assert response.json()["detail"] == "请先登录"


def test_login_error_is_400_and_keeps_message(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]

    response = client.post(
        f"/api/sessions/{session_id}/login",
        json={"account": "a", "password": "p", "captcha": "bad"},
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "验证码错误，请刷新后重试"


def test_logged_in_session_lists_evaluations(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]
    client.post(
        f"/api/sessions/{session_id}/login",
        json={"account": "a", "password": "p", "captcha": "ok"},
    )

    response = client.get(f"/api/sessions/{session_id}/evaluations")

    assert response.status_code == 200
    assert response.json() == [
        {"id": "0", "course_name": "匿名课程 A", "teacher_name": "匿名教师 A", "status": "未评"}
    ]


def test_preset_and_submit_routes_return_expected_schema(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]
    client.post(
        f"/api/sessions/{session_id}/login",
        json={"account": "a", "password": "p", "captcha": "ok"},
    )

    preset = client.post(
        f"/api/sessions/{session_id}/evaluations/0/preset",
        json={"target_score": 8},
    )
    submit = client.post(
        f"/api/sessions/{session_id}/evaluations/0/submit",
        json={"selections": {"i1": "i1-b"}},
    )

    assert preset.status_code == 200
    assert preset.json() == {"selections": {"i1": "i1-b"}, "total_score": 8.0}
    assert submit.status_code == 200
    assert submit.json() == {"ok": True, "message": "保存成功"}


def test_expired_jw_session_maps_to_401_and_marks_session_logged_out(monkeypatch):
    fake_store = install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]
    client.post(
        f"/api/sessions/{session_id}/login",
        json={"account": "a", "password": "p", "captcha": "ok"},
    )

    def raise_expired():
        raise JwSessionExpiredError("登录已过期，请重新登录")

    fake_store.next_client.list_evaluations = raise_expired

    response = client.get(f"/api/sessions/{session_id}/evaluations")

    assert response.status_code == 401
    assert response.json()["detail"] == "登录已过期，请重新登录"
    assert fake_store.sessions[session_id]["logged_in"] is False


def test_upstream_unavailable_maps_to_503_and_keeps_session(monkeypatch):
    fake_store = install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]
    client.post(
        f"/api/sessions/{session_id}/login",
        json={"account": "a", "password": "p", "captcha": "ok"},
    )

    def raise_upstream():
        raise JwUpstreamError("教务系统暂时不可用，请稍后重试")

    fake_store.next_client.list_evaluations = raise_upstream

    response = client.get(f"/api/sessions/{session_id}/evaluations")

    assert response.status_code == 503
    assert response.json()["detail"] == "教务系统暂时不可用，请稍后重试"
    assert fake_store.sessions[session_id]["logged_in"] is True
