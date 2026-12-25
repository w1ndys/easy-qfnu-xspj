import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, TypeVar

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.demo_client import DemoJwClient
from backend.schemas import (
    AuthLoginRequest,
    AuthTokenResponse,
    CaptchaResponse,
    CreateLoginSessionResponse,
    EvaluationDetail,
    EvaluationSummary,
    MessageResponse,
    PresetRequest,
    PresetResponse,
    SubmitRequest,
)
from backend.services.jw_client import (
    JwClient,
    JwClientError,
    JwSessionExpiredError,
    JwUpstreamError,
)
from backend.services.upstream_diagnostics import (
    safe_body_preview,
    upstream_status_code,
)
from backend.session_store import (
    AuthSessionStore,
    ClientSession,
    PendingLoginStore,
    close_client_session,
)


PROJECT_ROOT = Path(__file__).resolve().parents[1]
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"
T = TypeVar("T")
logger = logging.getLogger(__name__)


app = FastAPI(title="QFNU Auto XSPJ Web API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

pending_login_store = PendingLoginStore()
auth_session_store = AuthSessionStore()


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


def handle_pending_login_error(error: Exception) -> HTTPException:
    if isinstance(error, JwClientError):
        return HTTPException(status_code=400, detail=str(error))
    if isinstance(error, JwSessionExpiredError):
        return HTTPException(status_code=401, detail=str(error))
    if isinstance(error, JwUpstreamError):
        return HTTPException(status_code=503, detail=str(error))
    logger.warning(
        "pending_login_unexpected_failure error_type=%s upstream_status=%s "
        "body_preview=%s",
        type(error).__name__,
        upstream_status_code(error),
        safe_body_preview(getattr(error, "response", None)),
    )
    return HTTPException(status_code=503, detail="教务系统暂时不可用，请稍后重试")


def get_pending_login_session(login_id: str) -> ClientSession:
    session = pending_login_store.get(login_id)
    if session is None:
        raise HTTPException(status_code=404, detail="登录会话不存在或已过期")
    return session


def extract_bearer_token(authorization: str | None) -> str:
    if authorization is None:
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    scheme, separator, token = authorization.partition(" ")
    token = token.strip()
    if separator == "" or scheme.lower() != "bearer" or token == "":
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    return token


def get_authenticated_session(
    authorization: str | None = Header(default=None),
) -> tuple[str, ClientSession]:
    token = extract_bearer_token(authorization)
    session = auth_session_store.get(token)
    if session is None:
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    return token, session


def handle_authenticated_session_error(token: str, error: Exception) -> HTTPException:
    if isinstance(error, JwSessionExpiredError):
        auth_session_store.delete(token)
        return HTTPException(status_code=401, detail="登录已过期，请重新登录")
    if isinstance(error, JwUpstreamError):
        return HTTPException(
            status_code=503,
            detail="教务系统暂时不可用，请稍后重试",
        )
    if isinstance(error, JwClientError):
        return HTTPException(status_code=400, detail=str(error))
    logger.error(
        "protected_operation_unexpected_failure error_type=%s upstream_status=%s "
        "body_preview=%s",
        type(error).__name__,
        upstream_status_code(error),
        safe_body_preview(getattr(error, "response", None)),
    )
    return HTTPException(status_code=500, detail="服务暂时不可用，请稍后重试")


def run_protected_session(
    token: str,
    session: ClientSession,
    operation: Callable[[JwClient], T],
) -> T:
    try:
        with session.lock:
            return operation(session.client)
    except Exception as error:
        raise handle_authenticated_session_error(token, error) from error


@app.post(
    "/api/auth/login-sessions",
    response_model=CreateLoginSessionResponse,
    status_code=201,
)
def create_login_session() -> CreateLoginSessionResponse:
    login_id, session = pending_login_store.create()
    try:
        with session.lock:
            image_base64 = session.client.fetch_captcha()
    except Exception as error:
        pending_login_store.delete(login_id)
        raise handle_pending_login_error(error) from error
    return CreateLoginSessionResponse(login_id=login_id, image_base64=image_base64)


@app.get(
    "/api/auth/login-sessions/{login_id}/captcha",
    response_model=CaptchaResponse,
)
def fetch_login_captcha(login_id: str) -> CaptchaResponse:
    session = get_pending_login_session(login_id)
    try:
        with session.lock:
            if pending_login_store.get(login_id) is not session:
                raise HTTPException(
                    status_code=404,
                    detail="登录会话不存在或已过期",
                )
            image_base64 = session.client.fetch_captcha()
    except HTTPException:
        raise
    except Exception as error:
        raise handle_pending_login_error(error) from error
    return CaptchaResponse(image_base64=image_base64)


@app.post("/api/auth/login", response_model=AuthTokenResponse)
def auth_login(request: AuthLoginRequest) -> AuthTokenResponse:
    session = get_pending_login_session(request.login_id)
    try:
        with session.lock:
            if pending_login_store.get(request.login_id) is not session:
                raise HTTPException(
                    status_code=404,
                    detail="登录会话不存在或已过期",
                )
            session.client.login(
                request.account,
                request.password,
                request.captcha,
            )
            transferred_session = pending_login_store.take(request.login_id)
            if transferred_session is None:
                raise HTTPException(
                    status_code=404,
                    detail="登录会话不存在或已过期",
                )
            try:
                token, expires_at = auth_session_store.create(transferred_session)
            except Exception:
                close_client_session(transferred_session)
                raise
    except HTTPException:
        raise
    except Exception as error:
        raise handle_pending_login_error(error) from error
    return AuthTokenResponse(token=token, expires_at=expires_at)


@app.post("/api/auth/demo-login", response_model=AuthTokenResponse)
def auth_demo_login() -> AuthTokenResponse:
    session = ClientSession(
        client=DemoJwClient(),
        last_active_at=datetime.now(timezone.utc),
    )
    token, expires_at = auth_session_store.create(session)
    return AuthTokenResponse(
        token=token,
        expires_at=expires_at,
        is_demo=True,
    )


@app.post("/api/auth/logout", response_model=MessageResponse)
def auth_logout(
    auth: tuple[str, ClientSession] = Depends(get_authenticated_session),
) -> MessageResponse:
    token, _ = auth
    auth_session_store.delete(token)
    return MessageResponse(ok=True, message="已退出登录")


@app.get("/api/evaluations", response_model=list[EvaluationSummary])
def list_authenticated_evaluations(
    auth: tuple[str, ClientSession] = Depends(get_authenticated_session),
) -> list[EvaluationSummary]:
    token, session = auth
    return run_protected_session(
        token,
        session,
        lambda client: client.list_evaluations(include_scores=True),
    )


@app.get("/api/evaluations/{course_id}", response_model=EvaluationDetail)
def get_authenticated_evaluation_detail(
    course_id: str,
    auth: tuple[str, ClientSession] = Depends(get_authenticated_session),
) -> EvaluationDetail:
    token, session = auth
    return run_protected_session(
        token,
        session,
        lambda client: client.get_evaluation_detail(course_id),
    )


@app.post("/api/evaluations/{course_id}/preset", response_model=PresetResponse)
def build_authenticated_preset(
    course_id: str,
    request: PresetRequest,
    auth: tuple[str, ClientSession] = Depends(get_authenticated_session),
) -> PresetResponse:
    token, session = auth
    return run_protected_session(
        token,
        session,
        lambda client: client.build_preset(course_id, request.target_score),
    )


@app.post(
    "/api/evaluations/{course_id}/submit",
    response_model=MessageResponse,
)
def submit_authenticated_evaluation(
    course_id: str,
    request: SubmitRequest,
    auth: tuple[str, ClientSession] = Depends(get_authenticated_session),
) -> MessageResponse:
    token, session = auth
    message = run_protected_session(
        token,
        session,
        lambda client: client.submit_evaluation(course_id, request.selections),
    )
    return MessageResponse(ok="保存成功" in message, message=message)


API_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]


@app.api_route("/api", methods=API_METHODS, include_in_schema=False)
@app.api_route("/api/{full_path:path}", methods=API_METHODS, include_in_schema=False)
def missing_api_route(full_path: str = "") -> None:
    raise HTTPException(status_code=404, detail="接口不存在")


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
