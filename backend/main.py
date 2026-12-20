from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.schemas import (
    CaptchaResponse,
    CreateSessionResponse,
    EvaluationDetail,
    EvaluationSummary,
    LoginRequest,
    MessageResponse,
    PresetRequest,
    PresetResponse,
    SubmitRequest,
)
from backend.services.jw_client import (
    JwClientError,
    JwSessionExpiredError,
    JwUpstreamError,
)
from backend.session_store import SessionStore


PROJECT_ROOT = Path(__file__).resolve().parents[1]
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"


app = FastAPI(title="QFNU Auto XSPJ Web API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

store = SessionStore()


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


def get_session(session_id: str, require_login: bool = False) -> dict:
    item = store.get(session_id)
    if not item:
        raise HTTPException(status_code=404, detail="会话不存在或已过期")
    if require_login and not item["logged_in"]:
        raise HTTPException(status_code=401, detail="请先登录")
    return item


def handle_client_error(error: Exception) -> HTTPException:
    if isinstance(error, JwSessionExpiredError):
        return HTTPException(status_code=401, detail=str(error))
    if isinstance(error, JwUpstreamError):
        return HTTPException(status_code=503, detail=str(error))
    if isinstance(error, JwClientError):
        return HTTPException(status_code=400, detail=str(error))
    return HTTPException(status_code=500, detail=f"教务系统请求失败: {error}")


def handle_protected_client_error(item: dict, error: Exception) -> HTTPException:
    if isinstance(error, JwSessionExpiredError):
        item["logged_in"] = False
    return handle_client_error(error)


@app.post("/api/sessions", response_model=CreateSessionResponse)
def create_session() -> CreateSessionResponse:
    return CreateSessionResponse(session_id=store.create())


@app.get("/api/sessions/{session_id}/captcha", response_model=CaptchaResponse)
def fetch_captcha(session_id: str) -> CaptchaResponse:
    item = get_session(session_id)
    try:
        return CaptchaResponse(image_base64=item["client"].fetch_captcha())
    except Exception as error:
        raise handle_client_error(error) from error


@app.post("/api/sessions/{session_id}/login", response_model=MessageResponse)
def login(session_id: str, request: LoginRequest) -> MessageResponse:
    item = get_session(session_id)
    try:
        item["client"].login(request.account, request.password, request.captcha)
        item["logged_in"] = True
        return MessageResponse(ok=True, message="登录成功")
    except Exception as error:
        raise handle_client_error(error) from error


@app.get(
    "/api/sessions/{session_id}/evaluations", response_model=list[EvaluationSummary]
)
def list_evaluations(session_id: str) -> list[EvaluationSummary]:
    item = get_session(session_id, require_login=True)
    try:
        return item["client"].list_evaluations()
    except Exception as error:
        raise handle_protected_client_error(item, error) from error


@app.get(
    "/api/sessions/{session_id}/evaluations/{course_id}", response_model=EvaluationDetail
)
def get_evaluation_detail(session_id: str, course_id: str) -> EvaluationDetail:
    item = get_session(session_id, require_login=True)
    try:
        return item["client"].get_evaluation_detail(course_id)
    except Exception as error:
        raise handle_protected_client_error(item, error) from error


@app.post(
    "/api/sessions/{session_id}/evaluations/{course_id}/preset",
    response_model=PresetResponse,
)
def build_preset(
    session_id: str, course_id: str, request: PresetRequest
) -> PresetResponse:
    item = get_session(session_id, require_login=True)
    try:
        return item["client"].build_preset(course_id, request.target_score)
    except Exception as error:
        raise handle_protected_client_error(item, error) from error


@app.post(
    "/api/sessions/{session_id}/evaluations/{course_id}/submit",
    response_model=MessageResponse,
)
def submit_evaluation(
    session_id: str, course_id: str, request: SubmitRequest
) -> MessageResponse:
    item = get_session(session_id, require_login=True)
    try:
        message = item["client"].submit_evaluation(course_id, request.selections)
        return MessageResponse(ok="保存成功" in message, message=message)
    except Exception as error:
        raise handle_protected_client_error(item, error) from error


if FRONTEND_DIST.exists():
    app.mount(
        "/assets",
        StaticFiles(directory=FRONTEND_DIST / "assets"),
        name="frontend-assets",
    )

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str) -> FileResponse:
        target = FRONTEND_DIST / full_path
        if target.is_file():
            return FileResponse(target)
        return FileResponse(FRONTEND_DIST / "index.html")
