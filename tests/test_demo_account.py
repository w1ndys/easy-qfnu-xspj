import pytest
from fastapi.testclient import TestClient

from backend.demo_client import DemoJwClient
from backend.main import app
from backend.services.jw_client import JwClientError


def forbid_real_network(monkeypatch) -> None:
    def fail_request(*_args, **_kwargs):
        raise AssertionError("演示客户端不应访问真实教务网络")

    monkeypatch.setattr("requests.Session.request", fail_request)


def test_demo_client_returns_fixed_courses_and_details_without_network(monkeypatch):
    forbid_real_network(monkeypatch)
    client = DemoJwClient()

    summaries = client.list_evaluations()

    assert [summary["id"] for summary in summaries] == [
        "demo-0",
        "demo-1",
        "demo-2",
    ]
    assert [summary["status"] for summary in summaries] == ["未评", "已评", "已提交"]
    assert all("演示课程" in summary["course_name"] for summary in summaries)
    assert all("演示教师" in summary["teacher_name"] for summary in summaries)
    with_scores = client.list_evaluations(include_scores=True)
    assert [summary["evaluated_score"] for summary in with_scores] == [
        None,
        80.0,
        84.0,
    ]

    detail = client.get_evaluation_detail("demo-0")
    assert len(detail["indicators"]) == 5
    assert detail["selections"] == {}
    assert all(len(indicator["options"]) == 5 for indicator in detail["indicators"])
    assert detail["total_score"] is None

    evaluated_detail = client.get_evaluation_detail("demo-1")
    assert len(evaluated_detail["selections"]) == 5
    assert evaluated_detail["total_score"] == 80


def test_demo_preset_uses_core_scoring(monkeypatch):
    forbid_real_network(monkeypatch)
    client = DemoJwClient()

    highest = client.build_preset("demo-0", 100)
    lowest = client.build_preset("demo-0", 40)

    assert highest["total_score"] == 100
    assert len(highest["selections"]) == 5
    assert lowest["total_score"] == 40
    assert len(set(lowest["selections"].values())) == 5


def test_demo_submit_validates_and_isolates_state(monkeypatch):
    forbid_real_network(monkeypatch)
    first = DemoJwClient()
    second = DemoJwClient()
    selections = first.build_preset("demo-0", 80)["selections"]

    with pytest.raises(JwClientError, match="尚未选择"):
        first.submit_evaluation("demo-0", {"i1": selections["i1"]})
    assert first.list_evaluations()[0]["status"] == "未评"

    assert first.submit_evaluation("demo-0", selections) == "保存成功"
    assert first.list_evaluations()[0]["status"] == "已提交"
    assert second.list_evaluations()[0]["status"] == "未评"


def test_demo_login_full_flow_updates_list_and_logout_requires_new_session(monkeypatch):
    forbid_real_network(monkeypatch)
    http = TestClient(app)

    login = http.post("/api/auth/demo-login")
    assert login.status_code == 200
    payload = login.json()
    assert payload["is_demo"] is True
    assert payload["token"]
    assert payload["expires_at"]
    assert "cookie" not in login.text.lower()
    headers = {"Authorization": f"Bearer {payload['token']}"}

    listed = http.get("/api/evaluations", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()) == 3

    detail = http.get("/api/evaluations/demo-0", headers=headers)
    assert detail.status_code == 200
    assert len(detail.json()["indicators"]) == 5

    preset = http.post(
        "/api/evaluations/demo-0/preset",
        headers=headers,
        json={"target_score": 80},
    )
    assert preset.status_code == 200
    assert preset.json()["total_score"] == 80

    submitted = http.post(
        "/api/evaluations/demo-0/submit",
        headers=headers,
        json={"selections": preset.json()["selections"]},
    )
    assert submitted.status_code == 200
    assert submitted.json() == {"ok": True, "message": "保存成功"}

    refreshed = http.get("/api/evaluations", headers=headers)
    assert refreshed.json()[0]["status"] == "已提交"
    assert refreshed.json()[0]["evaluated_score"] == 80

    assert http.post("/api/auth/logout", headers=headers).status_code == 200
    assert http.get("/api/evaluations", headers=headers).status_code == 401

    restarted = http.post("/api/auth/demo-login")
    restarted_headers = {
        "Authorization": f"Bearer {restarted.json()['token']}",
    }
    assert (
        http.get("/api/evaluations", headers=restarted_headers).json()[0]["status"]
        == "未评"
    )
    http.post("/api/auth/logout", headers=restarted_headers)


def test_demo_sessions_do_not_share_submission_state(monkeypatch):
    forbid_real_network(monkeypatch)
    http = TestClient(app)
    first_token = http.post("/api/auth/demo-login").json()["token"]
    second_token = http.post("/api/auth/demo-login").json()["token"]
    first_headers = {"Authorization": f"Bearer {first_token}"}
    second_headers = {"Authorization": f"Bearer {second_token}"}
    selections = http.post(
        "/api/evaluations/demo-0/preset",
        headers=first_headers,
        json={"target_score": 80},
    ).json()["selections"]

    assert (
        http.post(
            "/api/evaluations/demo-0/submit",
            headers=first_headers,
            json={"selections": selections},
        ).status_code
        == 200
    )

    first_list = http.get("/api/evaluations", headers=first_headers).json()
    second_list = http.get("/api/evaluations", headers=second_headers).json()
    assert first_list[0]["status"] == "已提交"
    assert second_list[0]["status"] == "未评"

    http.post("/api/auth/logout", headers=first_headers)
    http.post("/api/auth/logout", headers=second_headers)
