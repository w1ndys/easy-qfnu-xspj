import re
from urllib.parse import urlsplit


SENSITIVE_VALUE_PATTERN = re.compile(
    r"(?i)\b(cookie|token|password|passwd|pwd|encoded|account|username|useraccount)"
    r"\b\s*[=:]\s*[^&\s<>\"']+"
)
LONG_ALPHANUMERIC_PATTERN = re.compile(r"[A-Za-z0-9_-]{24,}")
LONG_DIGITS_PATTERN = re.compile(r"\d{8,}")
WHITESPACE_PATTERN = re.compile(r"\s+")


def upstream_status_code(error_or_response: object) -> int | None:
    response = getattr(error_or_response, "response", error_or_response)
    status_code = getattr(response, "status_code", None)
    return status_code if isinstance(status_code, int) else None


def safe_body_preview(response: object | None, limit: int = 800) -> str:
    if response is None:
        return ""

    text = getattr(response, "text", "") or ""
    redacted = SENSITIVE_VALUE_PATTERN.sub(
        lambda match: f"{match.group(1)}=<redacted>",
        text,
    )
    redacted = LONG_DIGITS_PATTERN.sub("<digits>", redacted)
    redacted = LONG_ALPHANUMERIC_PATTERN.sub("<redacted>", redacted)
    return WHITESPACE_PATTERN.sub(" ", redacted).strip()[:limit]


def safe_location_path(response: object | None) -> str:
    if response is None:
        return ""

    headers = getattr(response, "headers", {}) or {}
    location = headers.get("Location", "") or ""
    if not location:
        return ""
    return urlsplit(location).path[:200]


def response_content_type(response: object | None) -> str:
    if response is None:
        return ""
    headers = getattr(response, "headers", {}) or {}
    return str(headers.get("Content-Type", "") or "")[:120]
