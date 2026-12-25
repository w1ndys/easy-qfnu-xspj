from dataclasses import dataclass, field


class EvaluationPayloadError(ValueError):
    """Raised when user selections cannot be converted into a valid submit payload."""


@dataclass(frozen=True)
class EvaluationOption:
    option_id: str
    label: str
    score: float
    selected: bool = False


@dataclass(frozen=True)
class EvaluationIndicator:
    id: str
    title: str
    options: list[EvaluationOption]


@dataclass(frozen=True)
class EvaluationSummary:
    id: str
    course_name: str
    teacher_name: str
    status: str | None = None
    evaluated_score: float | None = None
    row: dict = field(default_factory=dict)


@dataclass(frozen=True)
class EvaluationDetail:
    id: str
    course_name: str
    teacher_name: str
    indicators: list[EvaluationIndicator]
    static_params: dict[str, str]
    indicator_order: list[str]
    row: dict
    href: str | None = None


def option_to_dict(option: EvaluationOption) -> dict:
    return {
        "option_id": option.option_id,
        "label": option.label,
        "score": option.score,
    }


def indicator_to_dict(indicator: EvaluationIndicator) -> dict:
    return {
        "id": indicator.id,
        "title": indicator.title,
        "options": [option_to_dict(option) for option in indicator.options],
    }


def to_summary_dict(summary: EvaluationSummary) -> dict:
    return {
        "id": summary.id,
        "course_name": summary.course_name,
        "teacher_name": summary.teacher_name,
        "status": summary.status,
        "evaluated_score": summary.evaluated_score,
    }


def to_detail_dict(
    detail: EvaluationDetail,
    selections: dict[str, str],
    total_score: float | None,
) -> dict:
    return {
        "id": detail.id,
        "course_name": detail.course_name,
        "teacher_name": detail.teacher_name,
        "indicators": [indicator_to_dict(indicator) for indicator in detail.indicators],
        "selections": selections,
        "total_score": total_score,
    }
