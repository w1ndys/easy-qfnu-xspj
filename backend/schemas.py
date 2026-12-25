from datetime import datetime

from pydantic import BaseModel


class CreateLoginSessionResponse(BaseModel):
    login_id: str
    image_base64: str


class AuthLoginRequest(BaseModel):
    login_id: str
    account: str
    password: str
    captcha: str


class AuthTokenResponse(BaseModel):
    token: str
    expires_at: datetime
    is_demo: bool = False


class CaptchaResponse(BaseModel):
    image_base64: str


class MessageResponse(BaseModel):
    ok: bool
    message: str


class EvaluationSummary(BaseModel):
    id: str
    course_name: str
    teacher_name: str
    status: str | None = None
    evaluated_score: float | None = None


class EvaluationOption(BaseModel):
    option_id: str
    label: str
    score: float


class EvaluationIndicator(BaseModel):
    id: str
    title: str
    options: list[EvaluationOption]


class EvaluationDetail(BaseModel):
    id: str
    course_name: str
    teacher_name: str
    indicators: list[EvaluationIndicator]
    selections: dict[str, str]
    total_score: float | None


class PresetRequest(BaseModel):
    target_score: int


class PresetResponse(BaseModel):
    selections: dict[str, str]
    total_score: float


class SubmitRequest(BaseModel):
    selections: dict[str, str]
