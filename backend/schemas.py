from pydantic import BaseModel


class CreateSessionResponse(BaseModel):
    session_id: str


class CaptchaResponse(BaseModel):
    image_base64: str


class LoginRequest(BaseModel):
    account: str
    password: str
    captcha: str


class MessageResponse(BaseModel):
    ok: bool
    message: str


class EvaluationSummary(BaseModel):
    id: str
    course_name: str
    teacher_name: str
    status: str | None = None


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
    total_score: float


class PresetRequest(BaseModel):
    target_score: int


class PresetResponse(BaseModel):
    selections: dict[str, str]
    total_score: float


class SubmitRequest(BaseModel):
    selections: dict[str, str]
