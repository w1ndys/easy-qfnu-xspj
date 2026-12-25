from pathlib import Path

from core.evaluation_models import EvaluationSummary
from core.evaluation_parser import (
    extract_form_data,
    extract_table_rows,
    extract_total_pages,
    parse_evaluation_detail,
    summaries_from_rows,
)

FIXTURES = Path(__file__).parent / "fixtures"


def read_fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def test_extract_table_rows_preserves_operation_href():
    rows = extract_table_rows(read_fixture("evaluation_list.html"))

    assert len(rows) == 2
    assert rows[0]["课程名称"] == "匿名课程 A"
    assert rows[0]["授课教师"] == "匿名教师 A"
    assert rows[0]["已评"] == ""
    assert rows[0]["是否提交"] == ""
    assert rows[0]["操作"] == {
        "text": "进入评价",
        "href": "/jsxsd/xspj/xspj_edit.do?key=a",
    }


def test_extract_form_data_supports_inputs_and_selects():
    data = extract_form_data(read_fixture("evaluation_list.html"))

    assert data["pj0502id"] == "batch-1"
    assert isinstance(data["pj01id"], list)
    assert set(data["pj01id"]) == {"teacher-filter"}
    assert data["pageSize"] == "15"


def test_extract_total_pages_from_page_text():
    assert extract_total_pages(read_fixture("evaluation_list.html")) == 2


def test_summaries_from_rows_uses_stable_index_ids():
    summaries = summaries_from_rows(extract_table_rows(read_fixture("evaluation_list.html")))

    assert summaries[0].id == "0"
    assert summaries[0].course_name == "匿名课程 A"
    assert summaries[0].teacher_name == "匿名教师 A"
    assert summaries[0].status == "未评"
    assert summaries[1].id == "1"
    assert summaries[1].status == "已提交"


def test_parse_evaluation_detail_extracts_static_params_and_options():
    summary = EvaluationSummary(
        id="0",
        course_name="匿名课程 A",
        teacher_name="匿名教师 A",
        status="未评",
        row={"操作": {"href": "/jsxsd/xspj/xspj_edit.do?key=a"}},
    )

    detail = parse_evaluation_detail(
        read_fixture("evaluation_detail.html"),
        summary,
        href="/jsxsd/xspj/xspj_edit.do?key=a",
    )

    assert detail.id == "0"
    assert detail.course_name == "匿名课程 A"
    assert detail.teacher_name == "匿名教师 A"
    assert detail.href == "/jsxsd/xspj/xspj_edit.do?key=a"
    assert detail.static_params == {
        "pj0502id": "batch-1",
        "pj05id": "form-1",
        "pj02id": "course-1",
        "pj01id": "teacher-1",
        "pj03id": "student-1",
    }
    assert detail.indicator_order == ["i1", "i2"]
    assert detail.indicators[0].id == "i1"
    assert detail.indicators[0].title == "师德师风"
    assert detail.indicators[0].options[0].option_id == "i1-a"
    assert detail.indicators[0].options[0].label == "优"
    assert detail.indicators[0].options[0].score == 10.0
    assert detail.indicators[1].options[1].label == "中"
    assert detail.indicators[1].options[1].score == 7.0


def test_parse_evaluation_detail_preserves_checked_options():
    summary = EvaluationSummary(
        id="1",
        course_name="匿名课程 B",
        teacher_name="匿名教师 B",
        status="已评",
        row={"操作": {"href": "/jsxsd/xspj/xspj_edit.do?key=b"}},
    )

    detail = parse_evaluation_detail(
        read_fixture("evaluation_detail_assessed.html"),
        summary,
    )

    assert [
        option.option_id
        for option in detail.indicators[0].options
        if option.selected
    ] == ["i1-b"]
    assert [
        option.option_id
        for option in detail.indicators[1].options
        if option.selected
    ] == ["i2-b"]
