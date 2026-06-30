from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import app


def test_health_returns_ok():
    client = TestClient(app)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_api_routes_still_return_api_errors_not_spa_html():
    client = TestClient(app)

    response = client.get("/api/sessions/missing/evaluations")

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")
    assert response.json()["detail"] == "会话不存在或已过期"


def test_frontend_dist_path_constant_points_to_expected_location():
    import backend.main as backend_main

    assert backend_main.FRONTEND_DIST == Path(__file__).resolve().parents[1] / "frontend" / "dist"
