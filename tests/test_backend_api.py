import pytest
from fastapi.testclient import TestClient

from backend.main import app


LEGACY_SESSION_ROUTES = [
    ("POST", "/api/sessions"),
    ("GET", "/api/sessions/session-1/captcha"),
    ("POST", "/api/sessions/session-1/login"),
    ("GET", "/api/sessions/session-1/evaluations"),
    ("GET", "/api/sessions/session-1/evaluations/0"),
    ("POST", "/api/sessions/session-1/evaluations/0/preset"),
    ("POST", "/api/sessions/session-1/evaluations/0/submit"),
]


@pytest.mark.parametrize(("method", "path"), LEGACY_SESSION_ROUTES)
def test_legacy_session_routes_are_removed(method: str, path: str):
    client = TestClient(app)

    response = client.request(method, path)

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")
    assert response.json() == {"detail": "接口不存在"}


@pytest.mark.parametrize("method", ["GET", "POST"])
def test_unknown_api_routes_do_not_fall_back_to_frontend_html(method: str):
    client = TestClient(app)

    response = client.request(method, "/api/unknown")

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")
    assert response.json() == {"detail": "接口不存在"}
