from pathlib import Path

import pytest

from core.evaluation_models import EvaluationPayloadError, EvaluationSummary
from core.evaluation_parser import parse_evaluation_detail
from core.evaluation_payload import build_submit_payload, score_text
from core.evaluation_scoring import (
    build_preset,
    calculate_total,
    default_selections,
    saved_selections,
)

FIXTURES = Path(__file__).parent / "fixtures"


def load_detail():
    summary = EvaluationSummary(
        id="0",
        course_name="匿名课程 A",
        teacher_name="匿名教师 A",
        status="未评",
        row={"操作": {"href": "/jsxsd/xspj/xspj_edit.do?key=a"}},
    )
    return parse_evaluation_detail(
        (FIXTURES / "evaluation_detail.html").read_text(encoding="utf-8"),
        summary,
        href="/jsxsd/xspj/xspj_edit.do?key=a",
    )


def test_default_selections_choose_first_option_for_each_indicator():
    detail = load_detail()

    assert default_selections(detail) == {"i1": "i1-a", "i2": "i2-a"}


def test_saved_selections_only_succeed_checked_options():
    detail = load_detail()

    assert saved_selections(detail) == {}


def test_calculate_total_sums_selected_option_scores():
    detail = load_detail()

    assert calculate_total(detail.indicators, {"i1": "i1-b", "i2": "i2-b"}) == 15.0


def test_build_preset_uses_best_integer_total_not_over_target_when_possible():
    detail = load_detail()

    selections, total = build_preset(detail, 17)

    assert selections == {"i1": "i1-a", "i2": "i2-b"}
    assert total == 17.0


def test_score_text_removes_unneeded_zeroes():
    assert score_text(10.0) == "10"
    assert score_text(8.5) == "8.5"
    assert score_text(8.25) == "8.25"


def test_build_submit_payload_includes_static_params_order_selection_and_scores():
    detail = load_detail()

    payload = build_submit_payload(detail, {"i1": "i1-b", "i2": "i2-a"})

    assert payload["pj0502id"] == "batch-1"
    assert payload["pj05id"] == "form-1"
    assert payload["pj02id"] == "course-1"
    assert payload["pj01id"] == "teacher-1"
    assert payload["pj03id"] == "student-1"
    assert payload["issubmit"] == "1"
    assert payload["pj06xh"] == ["i1", "i2"]
    assert payload["pj0601id_i1"] == "i1-b"
    assert payload["pj0601id_i2"] == "i2-a"
    assert payload["pj0601fz_i1_i1-a"] == "10"
    assert payload["pj0601fz_i1_i1-b"] == "8"
    assert payload["pj0601fz_i2_i2-a"] == "10"
    assert payload["pj0601fz_i2_i2-b"] == "7"


def test_build_submit_payload_rejects_missing_selection():
    detail = load_detail()

    with pytest.raises(EvaluationPayloadError, match="指标 师德师风 尚未选择"):
        build_submit_payload(detail, {"i2": "i2-a"})


def test_build_submit_payload_rejects_invalid_selection():
    detail = load_detail()

    with pytest.raises(EvaluationPayloadError, match="指标 师德师风 的选项无效"):
        build_submit_payload(detail, {"i1": "bad-option", "i2": "i2-a"})
