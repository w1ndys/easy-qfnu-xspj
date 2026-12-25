import base64

from backend.services.jw_client import JwClient, JwClientError
from core.evaluation_models import (
    EvaluationDetail,
    EvaluationIndicator,
    EvaluationOption,
    EvaluationSummary,
    to_detail_dict,
    to_summary_dict,
)
from core.evaluation_payload import EvaluationPayloadError, build_submit_payload
from core.evaluation_scoring import (
    build_preset as build_score_preset,
    calculate_total,
)


DEMO_COURSES = (
    ("demo-0", "演示课程 · 高等数学", "演示教师 · 张老师", "未评"),
    ("demo-1", "演示课程 · 大学英语", "演示教师 · 李老师", "已评"),
    ("demo-2", "演示课程 · 程序设计", "演示教师 · 王老师", "已提交"),
)

DEMO_INDICATOR_TITLES = (
    "师德师风",
    "教学准备",
    "教学内容",
    "教学方法",
    "教学效果",
)

DEMO_OPTIONS = (
    ("优秀", 20.0),
    ("良好", 16.0),
    ("中等", 14.0),
    ("及格", 12.0),
    ("不及格", 8.0),
)


def _build_demo_detail(
    course_id: str,
    course_name: str,
    teacher_name: str,
) -> EvaluationDetail:
    indicators: list[EvaluationIndicator] = []
    indicator_order: list[str] = []
    for index, title in enumerate(DEMO_INDICATOR_TITLES, start=1):
        indicator_id = f"i{index}"
        indicator_order.append(indicator_id)
        options = [
            EvaluationOption(
                option_id=f"{indicator_id}-{option_index}",
                label=label,
                score=score,
            )
            for option_index, (label, score) in enumerate(DEMO_OPTIONS, start=1)
        ]
        indicators.append(
            EvaluationIndicator(
                id=indicator_id,
                title=title,
                options=options,
            )
        )
    return EvaluationDetail(
        id=course_id,
        course_name=course_name,
        teacher_name=teacher_name,
        indicators=indicators,
        static_params={},
        indicator_order=indicator_order,
        row={},
        href=None,
    )


class DemoJwClient(JwClient):
    def __init__(self) -> None:
        super().__init__()
        self.course_statuses = {
            course_id: status
            for course_id, _course_name, _teacher_name, status in DEMO_COURSES
        }
        self.demo_details = {
            course_id: _build_demo_detail(course_id, course_name, teacher_name)
            for course_id, course_name, teacher_name, _status in DEMO_COURSES
        }
        self.demo_saved_selections = {
            "demo-1": {
                f"i{index}": f"i{index}-2"
                for index in range(1, len(DEMO_INDICATOR_TITLES) + 1)
            },
            "demo-2": {
                f"i{index}": f"i{index}-{2 if index < 5 else 1}"
                for index in range(1, len(DEMO_INDICATOR_TITLES) + 1)
            },
        }

    def fetch_captcha(self) -> str:
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40">'
            '<rect width="120" height="40" fill="#f4f4f5"/>'
            '<text x="60" y="27" text-anchor="middle" font-size="18" '
            'font-family="sans-serif" fill="#18181b">DEMO</text></svg>'
        )
        encoded = base64.b64encode(svg.encode("utf-8")).decode("ascii")
        return f"data:image/svg+xml;base64,{encoded}"

    def login(self, account: str, password: str, captcha: str) -> None:
        raise JwClientError("演示会话无需账号密码登录")

    def check_login_status(self) -> bool:
        return True

    def list_evaluations(self, include_scores: bool = False) -> list[dict]:
        return [
            to_summary_dict(
                EvaluationSummary(
                    id=course_id,
                    course_name=course_name,
                    teacher_name=teacher_name,
                    status=self.course_statuses[course_id],
                    evaluated_score=(
                        calculate_total(
                            self.demo_details[course_id].indicators,
                            self.demo_saved_selections[course_id],
                        )
                        if include_scores
                        and course_id in self.demo_saved_selections
                        else None
                    ),
                )
            )
            for course_id, course_name, teacher_name, _status in DEMO_COURSES
        ]

    def get_evaluation_detail(self, course_id: str) -> dict:
        detail = self._get_demo_detail(course_id)
        selections = dict(self.demo_saved_selections.get(course_id, {}))
        total_score = (
            calculate_total(detail.indicators, selections)
            if selections
            else None
        )
        return to_detail_dict(detail, selections, total_score)

    def build_preset(self, course_id: str, target_score: int) -> dict:
        detail = self._get_demo_detail(course_id)
        selections, total_score = build_score_preset(detail, target_score)
        return {"selections": selections, "total_score": total_score}

    def submit_evaluation(self, course_id: str, selections: dict[str, str]) -> str:
        detail = self._get_demo_detail(course_id)
        try:
            build_submit_payload(detail, selections)
        except EvaluationPayloadError as error:
            raise JwClientError(str(error)) from error
        self.course_statuses[course_id] = "已提交"
        self.demo_saved_selections[course_id] = dict(selections)
        return "保存成功"

    def _get_demo_detail(self, course_id: str) -> EvaluationDetail:
        detail = self.demo_details.get(course_id)
        if detail is None:
            raise JwClientError("课程不存在")
        return detail
