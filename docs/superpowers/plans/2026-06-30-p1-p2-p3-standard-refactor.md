# P1/P2/P3 Standard Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add tested shared evaluation core logic, refactor CLI/Web to reuse it, and improve Web submission safety, session errors, and status refresh.

**Architecture:** Keep `python main.py` and existing FastAPI routes stable while moving HTML parsing, scoring, and submit payload construction into focused `core/evaluation_*` modules. The backend `JwClient` becomes a network/session coordinator; CLI adapters keep their public method names but delegate parsing and payload construction to shared core functions.

**Tech Stack:** Python 3.11+, FastAPI, pytest, FastAPI TestClient, BeautifulSoup/lxml, Vue 3, Vant, TypeScript, Vite.

## Global Constraints

- Preserve `python main.py` as the CLI entry point.
- Preserve current Web API paths under `/api/sessions/...`.
- Tests must not call the real QFNU/强智教务 system.
- Web remains a per-course manual confirmation flow; do not add Web batch submission.
- Session state stays in memory; do not add a database.
- Keep user-facing Chinese error messages clear and specific.
- Commit only when the user explicitly asks this session; task commit steps are instructions for a future executor.

---

## File Structure

Create:

- `core/evaluation_models.py` — dataclasses and domain exceptions used by shared parser/scoring/payload code.
- `core/evaluation_parser.py` — pure HTML parsing helpers for list pages and detail pages.
- `core/evaluation_scoring.py` — pure total-score and target-preset helpers.
- `core/evaluation_payload.py` — pure submit payload construction and selection validation.
- `tests/fixtures/evaluation_list.html` — anonymous list-page fixture with two courses and pagination metadata.
- `tests/fixtures/evaluation_detail.html` — anonymous detail-page fixture with two indicators and realistic hidden fields.
- `tests/test_evaluation_parser.py` — parser unit tests.
- `tests/test_evaluation_scoring_payload.py` — scoring and payload unit tests.
- `tests/test_backend_api.py` — FastAPI route tests using a fake client and fake session store.

Modify:

- `pyproject.toml` — add test dependencies.
- `requirements.txt` — add test dependencies for pip users.
- `backend/services/jw_client.py` — delegate parsing, scoring, and payload construction to shared core modules.
- `backend/main.py` — normalize HTTP error raising and keep route behavior compatible.
- `core/xspj_list.py` — use shared list parser while preserving `XspjList.get_xspj_list()` return shape.
- `core/xspj_save.py` — use shared detail parser and payload builder while preserving method names.
- `frontend/src/services/api.ts` — add `ApiError`, session clearing, and typed selected option summaries.
- `frontend/src/views/LoginView.vue` — preserve account/password on captcha error and reset captcha only.
- `frontend/src/views/EvaluationListView.vue` — reload list when returning from a successful submit.
- `frontend/src/views/EvaluationDetailView.vue` — add full submission summary and safer submit wording.

---

### Task 1: Add Test Tooling and Shared Core Models

**Files:**
- Modify: `pyproject.toml`
- Modify: `requirements.txt`
- Create: `core/evaluation_models.py`

**Interfaces:**
- Produces: `EvaluationOption`, `EvaluationIndicator`, `EvaluationDetail`, `EvaluationSummary`, `EvaluationPayloadError`, `to_summary_dict(summary)`, `to_detail_dict(detail, selections, total_score)`.
- Consumes: none.

- [ ] **Step 1: Add test dependencies to project metadata**

In `pyproject.toml`, update the `dependencies` array so it includes `pytest` and `httpx` exactly once:

```toml
[project]
name = "qfnu-auto-xspj"
version = "0.1.0"
description = "Add your description here"
readme = "README.md"
requires-python = ">=3.11"
dependencies = [
    "beautifulsoup4>=4.14.3",
    "colorlog>=6.10.1",
    "ddddocr>=1.5.6",
    "fastapi>=0.115.0",
    "flask>=3.0.0",
    "httpx>=0.28.0",
    "lxml>=6.0.2",
    "pillow>=12.0.0",
    "pytest>=8.0.0",
    "python-dotenv>=1.2.1",
    "requests>=2.32.5",
    "uvicorn>=0.32.0",
]
```

Append these lines to `requirements.txt` if absent:

```text
pytest
httpx
```

- [ ] **Step 2: Create shared model tests by importing the new module**

Run this command before creating the module:

```bash
python - <<'PY'
from core.evaluation_models import EvaluationDetail, EvaluationIndicator, EvaluationOption
print(EvaluationDetail)
print(EvaluationIndicator)
print(EvaluationOption)
PY
```

Expected: FAIL with `ModuleNotFoundError: No module named 'core.evaluation_models'`.

- [ ] **Step 3: Create `core/evaluation_models.py`**

Write this file:

```python
from dataclasses import dataclass, field


class EvaluationPayloadError(ValueError):
    """Raised when user selections cannot be converted into a valid submit payload."""


@dataclass(frozen=True)
class EvaluationOption:
    option_id: str
    label: str
    score: float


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
    }


def to_detail_dict(
    detail: EvaluationDetail,
    selections: dict[str, str],
    total_score: float,
) -> dict:
    return {
        "id": detail.id,
        "course_name": detail.course_name,
        "teacher_name": detail.teacher_name,
        "indicators": [indicator_to_dict(indicator) for indicator in detail.indicators],
        "selections": selections,
        "total_score": total_score,
    }
```

- [ ] **Step 4: Verify imports pass**

Run:

```bash
python - <<'PY'
from core.evaluation_models import EvaluationDetail, EvaluationIndicator, EvaluationOption
print(EvaluationDetail.__name__)
print(EvaluationIndicator.__name__)
print(EvaluationOption.__name__)
PY
```

Expected: PASS and prints the three class names.

- [ ] **Step 5: Commit task changes when commits are authorized**

```bash
git add pyproject.toml requirements.txt core/evaluation_models.py
git commit -m "test: add evaluation model foundation"
```

---

### Task 2: Implement Shared HTML Parser with Fixtures

**Files:**
- Create: `tests/fixtures/evaluation_list.html`
- Create: `tests/fixtures/evaluation_detail.html`
- Create: `tests/test_evaluation_parser.py`
- Create: `core/evaluation_parser.py`

**Interfaces:**
- Consumes: `EvaluationSummary`, `EvaluationDetail`, `EvaluationIndicator`, `EvaluationOption` from `core.evaluation_models`.
- Produces:
  - `extract_table_rows(html: str) -> list[dict]`
  - `extract_form_data(html: str) -> dict[str, str | list[str]]`
  - `extract_total_pages(html: str) -> int`
  - `summaries_from_rows(rows: list[dict]) -> list[EvaluationSummary]`
  - `parse_evaluation_detail(html: str, summary: EvaluationSummary, href: str | None = None) -> EvaluationDetail`

- [ ] **Step 1: Create anonymous list fixture**

Write `tests/fixtures/evaluation_list.html`:

```html
<html>
  <body>
    <form id="Form1">
      <input type="hidden" name="pj0502id" value="batch-1" />
      <input type="hidden" name="pj01id" value="teacher-filter" />
      <select name="pageSize"><option value="15" selected>15</option></select>
    </form>
    <table id="dataList">
      <tr>
        <th>课程名称</th>
        <th>授课教师</th>
        <th>评价状态</th>
        <th>操作</th>
      </tr>
      <tr>
        <td>匿名课程 A</td>
        <td>匿名教师 A</td>
        <td>未评</td>
        <td><a href="/jsxsd/xspj/xspj_edit.do?key=a">进入评价</a></td>
      </tr>
      <tr>
        <td>匿名课程 B</td>
        <td>匿名教师 B</td>
        <td>已评</td>
        <td><a href="/jsxsd/xspj/xspj_edit.do?key=b">查看评价</a></td>
      </tr>
    </table>
    <div>页次：1/2</div>
  </body>
</html>
```

- [ ] **Step 2: Create anonymous detail fixture**

Write `tests/fixtures/evaluation_detail.html`:

```html
<html>
  <body>
    <form id="Form1">
      <input type="hidden" name="pj0502id" value="batch-1" />
      <input type="hidden" name="pj05id" value="form-1" />
      <input type="hidden" name="pj02id" value="course-1" />
      <input type="hidden" name="pj01id" value="teacher-1" />
      <input type="hidden" name="pj03id" value="student-1" />
      <tr>
        <td>师德师风</td>
        <td name="zbtd">
          <input type="hidden" name="pj06xh" value="i1" />
          <input type="radio" value="i1-a" /> 优(10)
          <input type="hidden" value="10" />
          <input type="radio" value="i1-b" /> 良(8)
          <input type="hidden" value="8" />
        </td>
      </tr>
      <tr>
        <td>教学准备</td>
        <td name="zbtd">
          <input type="hidden" name="pj06xh" value="i2" />
          <input type="radio" value="i2-a" /> 优(10)
          <input type="hidden" value="10" />
          <input type="radio" value="i2-b" /> 中(7)
          <input type="hidden" value="7" />
        </td>
      </tr>
    </form>
  </body>
</html>
```

- [ ] **Step 3: Write failing parser tests**

Write `tests/test_evaluation_parser.py`:

```python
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
    assert rows[0]["评价状态"] == "未评"
    assert rows[0]["操作"] == {
        "text": "进入评价",
        "href": "/jsxsd/xspj/xspj_edit.do?key=a",
    }


def test_extract_form_data_supports_inputs_and_selects():
    data = extract_form_data(read_fixture("evaluation_list.html"))

    assert data["pj0502id"] == "batch-1"
    assert data["pj01id"] == "teacher-filter"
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
    assert summaries[1].status == "已评"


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
```

- [ ] **Step 4: Run parser tests and verify they fail**

Run:

```bash
pytest tests/test_evaluation_parser.py -v
```

Expected: FAIL with `ModuleNotFoundError: No module named 'core.evaluation_parser'`.

- [ ] **Step 5: Implement `core/evaluation_parser.py`**

Write this file:

```python
import re
from bs4 import BeautifulSoup

from core.evaluation_models import (
    EvaluationDetail,
    EvaluationIndicator,
    EvaluationOption,
    EvaluationSummary,
)


def extract_table_rows(html: str) -> list[dict]:
    soup = BeautifulSoup(html, "lxml")
    table = soup.find("table", id="dataList")
    if not table:
        raise ValueError("未找到评价列表表格")

    headers = [th.get_text(strip=True) for th in table.find_all("th")]
    rows: list[dict] = []
    for row in table.find_all("tr")[1:]:
        cells = row.find_all("td")
        row_data: dict = {}
        for index, header in enumerate(headers):
            if index >= len(cells):
                row_data[header] = None
                continue
            cell = cells[index]
            if header == "操作":
                link = cell.find("a")
                row_data[header] = (
                    {"text": link.get_text(strip=True), "href": link.get("href")}
                    if link
                    else None
                )
            else:
                row_data[header] = cell.get_text(strip=True)
        rows.append(row_data)
    return rows


def extract_form_data(html: str) -> dict[str, str | list[str]]:
    soup = BeautifulSoup(html, "lxml")
    form_data: dict[str, str | list[str]] = {}
    for field in soup.find_all(["input", "select"]):
        name = field.get("name")
        if not name:
            continue
        value = field.get("value", "")
        if field.name == "select":
            selected = field.find("option", selected=True) or field.find("option")
            value = selected.get("value", "") if selected else ""
        if name in form_data:
            existing = form_data[name]
            if not isinstance(existing, list):
                form_data[name] = [existing]
            form_data[name].append(value)
        else:
            form_data[name] = value
    return form_data


def extract_total_pages(html: str) -> int:
    for pattern in [r"共(\d+)页", r"第\s*\d+\s*/\s*(\d+)\s*页", r"页次：\d+/(\d+)"]:
        match = re.search(pattern, html)
        if match:
            return int(match.group(1))
    return 1


def summaries_from_rows(rows: list[dict]) -> list[EvaluationSummary]:
    return [summary_from_row(index, row) for index, row in enumerate(rows)]


def summary_from_row(index: int, row: dict) -> EvaluationSummary:
    return EvaluationSummary(
        id=str(index),
        course_name=row.get("课程名称") or row.get("课程") or "未知课程",
        teacher_name=row.get("授课教师") or row.get("教师") or "未知教师",
        status=row.get("评价状态") or row.get("状态"),
        row=row,
    )


def parse_evaluation_detail(
    html: str,
    summary: EvaluationSummary,
    href: str | None = None,
) -> EvaluationDetail:
    soup = BeautifulSoup(html, "html.parser")
    form = soup.find("form", {"id": "Form1"})
    if not form:
        raise ValueError("未找到评教表单")

    static_params: dict[str, str] = {}
    for input_tag in form.find_all("input", {"type": "hidden"}):
        name = input_tag.get("name")
        if name and name != "pj06xh":
            static_params[name] = input_tag.get("value", "")

    indicators: list[EvaluationIndicator] = []
    indicator_order: list[str] = []
    rows = form.select('tr:has(input[name="pj06xh"])')
    for row in rows:
        indicator_input = row.find("input", {"name": "pj06xh"})
        if not indicator_input:
            continue
        indicator_id = indicator_input.get("value", "")
        indicator_order.append(indicator_id)
        title_cell = row.find("td")
        title = title_cell.get_text(" ", strip=True) if title_cell else indicator_id
        options_cell = row.find("td", {"name": "zbtd"}) or row
        options: list[EvaluationOption] = []
        for radio in options_cell.find_all("input", {"type": "radio"}):
            option_id = radio.get("value", "")
            score_input = radio.find_next_sibling("input", {"type": "hidden"})
            label_text = str(radio.next_sibling).strip() if radio.next_sibling else ""
            label_match = re.search(r"([^()]+)\(([^)]+)\)", label_text)
            label = label_match.group(1).strip() if label_match else label_text or option_id
            score = float(score_input.get("value", "0")) if score_input and score_input.get("value") else 0.0
            options.append(EvaluationOption(option_id=option_id, label=label, score=score))
        if options:
            indicators.append(EvaluationIndicator(id=indicator_id, title=title, options=options))

    if not indicators:
        raise ValueError("未解析到评价指标")

    return EvaluationDetail(
        id=summary.id,
        course_name=summary.course_name,
        teacher_name=summary.teacher_name,
        indicators=indicators,
        static_params=static_params,
        indicator_order=indicator_order,
        row=summary.row,
        href=href,
    )
```

- [ ] **Step 6: Run parser tests and verify they pass**

Run:

```bash
pytest tests/test_evaluation_parser.py -v
```

Expected: all tests PASS.

- [ ] **Step 7: Commit task changes when commits are authorized**

```bash
git add core/evaluation_parser.py tests/fixtures/evaluation_list.html tests/fixtures/evaluation_detail.html tests/test_evaluation_parser.py
git commit -m "test: cover shared evaluation parser"
```

---

### Task 3: Implement Shared Scoring and Payload Builder

**Files:**
- Create: `tests/test_evaluation_scoring_payload.py`
- Create: `core/evaluation_scoring.py`
- Create: `core/evaluation_payload.py`

**Interfaces:**
- Consumes: `EvaluationDetail`, `EvaluationPayloadError` from `core.evaluation_models`.
- Produces:
  - `calculate_total(indicators: list[EvaluationIndicator], selections: dict[str, str]) -> float`
  - `default_selections(detail: EvaluationDetail) -> dict[str, str]`
  - `build_preset(detail: EvaluationDetail, target_score: int) -> tuple[dict[str, str], float]`
  - `build_submit_payload(detail: EvaluationDetail, selections: dict[str, str]) -> dict`
  - `score_text(score: float) -> str`

- [ ] **Step 1: Write failing scoring and payload tests**

Write `tests/test_evaluation_scoring_payload.py`:

```python
from pathlib import Path

import pytest

from core.evaluation_models import EvaluationPayloadError, EvaluationSummary
from core.evaluation_parser import parse_evaluation_detail
from core.evaluation_payload import build_submit_payload, score_text
from core.evaluation_scoring import build_preset, calculate_total, default_selections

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
```

- [ ] **Step 2: Run tests and verify they fail**

Run:

```bash
pytest tests/test_evaluation_scoring_payload.py -v
```

Expected: FAIL with missing `core.evaluation_scoring` or `core.evaluation_payload`.

- [ ] **Step 3: Implement `core/evaluation_scoring.py`**

Write this file:

```python
from core.evaluation_models import EvaluationDetail, EvaluationIndicator


def calculate_total(indicators: list[EvaluationIndicator], selections: dict[str, str]) -> float:
    total = 0.0
    for indicator in indicators:
        selected = selections.get(indicator.id)
        for option in indicator.options:
            if option.option_id == selected:
                total += option.score
                break
    return round(total, 2)


def default_selections(detail: EvaluationDetail) -> dict[str, str]:
    return {
        indicator.id: indicator.options[0].option_id
        for indicator in detail.indicators
        if indicator.options
    }


def build_preset(detail: EvaluationDetail, target_score: int) -> tuple[dict[str, str], float]:
    totals: dict[int, dict[str, str]] = {0: {}}
    for indicator in detail.indicators:
        next_totals: dict[int, dict[str, str]] = {}
        for total, selections in totals.items():
            for option in indicator.options:
                score = int(round(option.score * 100))
                new_total = total + score
                if new_total not in next_totals:
                    new_selections = selections.copy()
                    new_selections[indicator.id] = option.option_id
                    next_totals[new_total] = new_selections
        totals = next_totals

    target = target_score * 100
    candidates = [score for score in totals if score <= target and score % 100 == 0]
    if not candidates:
        candidates = [score for score in totals if score % 100 == 0]
    if not candidates:
        candidates = list(totals)
    best_total = min(candidates, key=lambda score: (abs(target - score), -score))
    return totals[best_total], best_total / 100
```

- [ ] **Step 4: Implement `core/evaluation_payload.py`**

Write this file:

```python
from core.evaluation_models import EvaluationDetail, EvaluationPayloadError


def score_text(score: float) -> str:
    return f"{score:.2f}".rstrip("0").rstrip(".")


def build_submit_payload(detail: EvaluationDetail, selections: dict[str, str]) -> dict:
    payload: dict = detail.static_params.copy()
    payload["issubmit"] = "1"
    payload["pj06xh"] = detail.indicator_order

    for indicator in detail.indicators:
        selected_option = selections.get(indicator.id)
        if not selected_option:
            raise EvaluationPayloadError(f"指标 {indicator.title} 尚未选择")

        option_ids = {option.option_id for option in indicator.options}
        if selected_option not in option_ids:
            raise EvaluationPayloadError(f"指标 {indicator.title} 的选项无效")

        payload[f"pj0601id_{indicator.id}"] = selected_option
        for option in indicator.options:
            payload[f"pj0601fz_{indicator.id}_{option.option_id}"] = score_text(option.score)

    return payload
```

- [ ] **Step 5: Run scoring and payload tests**

Run:

```bash
pytest tests/test_evaluation_scoring_payload.py -v
```

Expected: all tests PASS.

- [ ] **Step 6: Run parser tests again to catch model regressions**

Run:

```bash
pytest tests/test_evaluation_parser.py tests/test_evaluation_scoring_payload.py -v
```

Expected: all tests PASS.

- [ ] **Step 7: Commit task changes when commits are authorized**

```bash
git add core/evaluation_scoring.py core/evaluation_payload.py tests/test_evaluation_scoring_payload.py
git commit -m "feat: add shared scoring and payload builder"
```

---

### Task 4: Refactor Backend JwClient to Use Shared Core and Add API Tests

**Files:**
- Modify: `backend/services/jw_client.py`
- Modify: `backend/main.py`
- Create: `tests/test_backend_api.py`

**Interfaces:**
- Consumes: parser/scoring/payload interfaces from Tasks 2 and 3.
- Produces: Same existing backend methods:
  - `JwClient.list_evaluations() -> list[dict]`
  - `JwClient.get_evaluation_detail(course_id: str) -> dict`
  - `JwClient.build_preset(course_id: str, target_score: int) -> dict`
  - `JwClient.submit_evaluation(course_id: str, selections: dict[str, str]) -> str`

- [ ] **Step 1: Write backend API tests with fake session store**

Write `tests/test_backend_api.py`:

```python
from fastapi.testclient import TestClient

from backend.main import app, store
from backend.services.jw_client import JwClientError


class FakeClient:
    def __init__(self):
        self.logged_in = False
        self.submitted = False

    def fetch_captcha(self):
        return "data:image/jpeg;base64,abc"

    def login(self, account: str, password: str, captcha: str):
        if captcha == "bad":
            raise JwClientError("验证码错误，请刷新后重试")
        self.logged_in = True

    def list_evaluations(self):
        return [
            {"id": "0", "course_name": "匿名课程 A", "teacher_name": "匿名教师 A", "status": "未评"}
        ]

    def get_evaluation_detail(self, course_id: str):
        return {
            "id": course_id,
            "course_name": "匿名课程 A",
            "teacher_name": "匿名教师 A",
            "indicators": [
                {
                    "id": "i1",
                    "title": "师德师风",
                    "options": [
                        {"option_id": "i1-a", "label": "优", "score": 10.0},
                        {"option_id": "i1-b", "label": "良", "score": 8.0},
                    ],
                }
            ],
            "selections": {"i1": "i1-a"},
            "total_score": 10.0,
        }

    def build_preset(self, course_id: str, target_score: int):
        return {"selections": {"i1": "i1-b"}, "total_score": 8.0}

    def submit_evaluation(self, course_id: str, selections: dict[str, str]):
        self.submitted = True
        return "保存成功"


class FakeStore:
    def __init__(self):
        self.sessions = {}
        self.next_client = FakeClient()

    def create(self):
        session_id = "session-1"
        self.sessions[session_id] = {
            "client": self.next_client,
            "logged_in": False,
        }
        return session_id

    def get(self, session_id: str):
        return self.sessions.get(session_id)


def install_fake_store(monkeypatch):
    fake_store = FakeStore()
    monkeypatch.setattr("backend.main.store", fake_store)
    return fake_store


def test_missing_session_returns_404(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)

    response = client.get("/api/sessions/missing/evaluations")

    assert response.status_code == 404
    assert response.json()["detail"] == "会话不存在或已过期"


def test_unlogged_session_returns_401(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]

    response = client.get(f"/api/sessions/{session_id}/evaluations")

    assert response.status_code == 401
    assert response.json()["detail"] == "请先登录"


def test_login_error_is_400_and_keeps_message(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]

    response = client.post(
        f"/api/sessions/{session_id}/login",
        json={"account": "a", "password": "p", "captcha": "bad"},
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "验证码错误，请刷新后重试"


def test_logged_in_session_lists_evaluations(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]
    client.post(
        f"/api/sessions/{session_id}/login",
        json={"account": "a", "password": "p", "captcha": "ok"},
    )

    response = client.get(f"/api/sessions/{session_id}/evaluations")

    assert response.status_code == 200
    assert response.json() == [
        {"id": "0", "course_name": "匿名课程 A", "teacher_name": "匿名教师 A", "status": "未评"}
    ]


def test_preset_and_submit_routes_return_expected_schema(monkeypatch):
    install_fake_store(monkeypatch)
    client = TestClient(app)
    session_id = client.post("/api/sessions").json()["session_id"]
    client.post(
        f"/api/sessions/{session_id}/login",
        json={"account": "a", "password": "p", "captcha": "ok"},
    )

    preset = client.post(
        f"/api/sessions/{session_id}/evaluations/0/preset",
        json={"target_score": 8},
    )
    submit = client.post(
        f"/api/sessions/{session_id}/evaluations/0/submit",
        json={"selections": {"i1": "i1-b"}},
    )

    assert preset.status_code == 200
    assert preset.json() == {"selections": {"i1": "i1-b"}, "total_score": 8.0}
    assert submit.status_code == 200
    assert submit.json() == {"ok": True, "message": "保存成功"}
```

- [ ] **Step 2: Run API tests before refactor**

Run:

```bash
pytest tests/test_backend_api.py -v
```

Expected: tests may PASS before refactor because routes already exist. If they fail due to missing `httpx`, install dependencies with the project package manager or `pip install -r requirements.txt`, then rerun.

- [ ] **Step 3: Update imports in `backend/services/jw_client.py`**

At the top of `backend/services/jw_client.py`, replace parser/scoring/payload-related local imports and add these imports:

```python
import base64
import re

import requests

from core.evaluation_models import EvaluationDetail, EvaluationPayloadError, EvaluationSummary, to_detail_dict, to_summary_dict
from core.evaluation_parser import extract_form_data, extract_table_rows, extract_total_pages, parse_evaluation_detail, summaries_from_rows
from core.evaluation_payload import build_submit_payload
from core.evaluation_scoring import build_preset as build_score_preset
from core.evaluation_scoring import calculate_total, default_selections
```

Remove `from bs4 import BeautifulSoup` from this file after moving parsing to shared core.

- [ ] **Step 4: Update `JwClient` cache fields**

In `JwClient.__init__`, use typed summary/detail caches:

```python
self.xspj_path: str | None = None
self.courses: list[EvaluationSummary] = []
self.detail_cache: dict[str, EvaluationDetail] = {}
```

- [ ] **Step 5: Replace `list_evaluations` implementation**

Replace the body of `JwClient.list_evaluations` with:

```python
def list_evaluations(self) -> list[dict]:
    self.xspj_path = self._get_xspj_path()
    url = f"{self.base_url}/jsxsd/xspj/xspj_list.do{self.xspj_path}"
    response = self.session.post(url, timeout=10)
    response.raise_for_status()
    rows = extract_table_rows(response.text)
    form_data = extract_form_data(response.text)
    total_pages = extract_total_pages(response.text)
    for page_index in range(2, total_pages + 1):
        page_data = form_data.copy()
        page_data["pageIndex"] = str(page_index)
        page_response = self.session.post(
            url,
            data=page_data,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Referer": url,
                "Origin": self.base_url,
            },
            timeout=10,
        )
        page_response.raise_for_status()
        rows.extend(extract_table_rows(page_response.text))

    self.courses = summaries_from_rows(rows)
    self.detail_cache.clear()
    return [to_summary_dict(summary) for summary in self.courses]
```

- [ ] **Step 6: Replace detail, preset, submit, and helper methods**

In `backend/services/jw_client.py`, replace `get_evaluation_detail`, `build_preset`, `submit_evaluation`, `_detail_response`, and `calculate_total` with:

```python
def get_evaluation_detail(self, course_id: str) -> dict:
    if course_id in self.detail_cache:
        return self._detail_response(course_id)

    summary = self._get_course_summary(course_id)
    href = summary.row.get("操作", {}).get("href")
    if not href:
        raise JwClientError("未找到课程打分页链接")

    response = self.session.get(f"{self.base_url}{href}", timeout=10)
    response.raise_for_status()
    self.detail_cache[course_id] = parse_evaluation_detail(response.text, summary, href=href)
    return self._detail_response(course_id)


def build_preset(self, course_id: str, target_score: int) -> dict:
    self.get_evaluation_detail(course_id)
    detail = self.detail_cache[course_id]
    selections, total_score = build_score_preset(detail, target_score)
    return {"selections": selections, "total_score": total_score}


def submit_evaluation(self, course_id: str, selections: dict[str, str]) -> str:
    self.get_evaluation_detail(course_id)
    detail = self.detail_cache[course_id]
    try:
        payload = build_submit_payload(detail, selections)
    except EvaluationPayloadError as error:
        raise JwClientError(str(error)) from error

    response = self.session.post(
        f"{self.base_url}/jsxsd/xspj/xspj_save.do", data=payload, timeout=10
    )
    response.raise_for_status()
    match = re.search(r"alert\('(.*)'\)", response.text)
    return match.group(1) if match else response.text[:120]


def _get_course_summary(self, course_id: str) -> EvaluationSummary:
    try:
        index = int(course_id)
        return self.courses[index]
    except (ValueError, IndexError):
        raise JwClientError("课程不存在") from None


def _detail_response(self, course_id: str) -> dict:
    detail = self.detail_cache[course_id]
    selections = default_selections(detail)
    total_score = calculate_total(detail.indicators, selections)
    return to_detail_dict(detail, selections, total_score)
```

Remove old private parser helpers from `JwClient` after this replacement:

- `_extract_table`
- `_extract_form_data`
- `_extract_total_pages`
- `_summary_from_row`
- `_get_course_row`
- `_parse_detail`
- `_score_text`

- [ ] **Step 7: Keep `backend/main.py` behavior stable**

Confirm `handle_client_error` still contains this logic:

```python
def handle_client_error(error: Exception) -> HTTPException:
    if isinstance(error, JwClientError):
        return HTTPException(status_code=400, detail=str(error))
    return HTTPException(status_code=500, detail=f"教务系统请求失败: {error}")
```

If any route uses `raise handle_client_error(error) from error`, keep that pattern.

- [ ] **Step 8: Run backend and core tests**

Run:

```bash
pytest tests/test_evaluation_parser.py tests/test_evaluation_scoring_payload.py tests/test_backend_api.py -v
```

Expected: all tests PASS.

- [ ] **Step 9: Commit task changes when commits are authorized**

```bash
git add backend/services/jw_client.py backend/main.py tests/test_backend_api.py
git commit -m "refactor: share evaluation core in web backend"
```

---

### Task 5: Refactor CLI Adapters to Use Shared Core

**Files:**
- Modify: `core/xspj_list.py`
- Modify: `core/xspj_save.py`
- Create or modify: `tests/test_cli_adapters.py`

**Interfaces:**
- Consumes: parser and payload interfaces from Tasks 2 and 3.
- Produces: Existing CLI-compatible methods:
  - `XspjList.get_xspj_list() -> str`
  - `XspjSave.extract_evaluation_payload(html_content: str, scenario: str = "scenario_98") -> dict`
  - `XspjSave.clear_restrictions_with_89() -> str`

- [ ] **Step 1: Write adapter tests without network access**

Write `tests/test_cli_adapters.py`:

```python
import json
from pathlib import Path

from core.xspj_list import extract_table_to_json
from core.xspj_save import XspjSave

FIXTURES = Path(__file__).parent / "fixtures"


def test_cli_extract_table_to_json_uses_shared_parser_shape():
    data = json.loads(extract_table_to_json((FIXTURES / "evaluation_list.html").read_text(encoding="utf-8")))

    assert data[0]["课程名称"] == "匿名课程 A"
    assert data[0]["操作"]["href"] == "/jsxsd/xspj/xspj_edit.do?key=a"
    assert data[1]["评价状态"] == "已评"


def test_cli_xspj_save_extract_payload_uses_shared_payload_builder(monkeypatch):
    def fake_init(self, xspj_path: str):
        self.url = f"http://zhjw.qfnu.edu.cn{xspj_path}"
        self.save_do_url = "http://zhjw.qfnu.edu.cn/jsxsd/xspj/xspj_save.do"
        self.scoring_strategies = {
            "scenario_98": {"description": "测试策略", "grades": ["优", "优"]},
            "scenario_89": {"description": "测试策略", "grades": ["良", "中"]},
            "scenario_clear": {"description": "测试策略", "grades": ["良", "中"]},
        }

    monkeypatch.setattr(XspjSave, "__init__", fake_init)
    saver = XspjSave("/jsxsd/xspj/xspj_edit.do?key=a")

    payload = saver.extract_evaluation_payload(
        (FIXTURES / "evaluation_detail.html").read_text(encoding="utf-8"),
        "scenario_89",
    )

    assert "error" not in payload
    assert payload["issubmit"] == "1"
    assert payload["pj06xh"] == ["i1", "i2"]
    assert payload["pj0601id_i1"] == "i1-b"
    assert payload["pj0601id_i2"] == "i2-b"
```

- [ ] **Step 2: Run CLI adapter tests before refactor**

Run:

```bash
pytest tests/test_cli_adapters.py -v
```

Expected: second test may fail before refactor if old strategy labels or parsing differ from the shared fixture.

- [ ] **Step 3: Refactor `core/xspj_list.py` table extraction**

At the top of `core/xspj_list.py`, add:

```python
from core.evaluation_parser import extract_form_data, extract_table_rows, extract_total_pages
```

Replace the body of `extract_table_to_json` with:

```python
def extract_table_to_json(html_content):
    """
    从HTML中提取表格信息，并将其整理成JSON格式。
    """
    try:
        all_rows_data = extract_table_rows(html_content)
    except ValueError as error:
        return json.dumps({"error": str(error)}, ensure_ascii=False, indent=4)

    log.debug(f"提取表格信息成功，返回结果: {all_rows_data}")
    log.info("提取表格信息成功")
    return json.dumps(all_rows_data, indent=4, ensure_ascii=False)
```

Replace `_extract_total_pages` body with:

```python
def _extract_total_pages(self, html_content):
    """从HTML中提取总页数"""
    total_pages = extract_total_pages(html_content)
    log.debug(f"从页面解析到总页数: {total_pages}")
    return total_pages
```

Replace `_extract_form_data` body with:

```python
def _extract_form_data(self, html_content):
    """从HTML中提取表单数据"""
    form_data = extract_form_data(html_content)
    log.debug(f"提取到的表单数据: {form_data}")
    return form_data
```

- [ ] **Step 4: Refactor `core/xspj_save.py` payload extraction**

At the top of `core/xspj_save.py`, add these imports and remove direct `BeautifulSoup` and `re` imports if they become unused:

```python
from core.evaluation_models import EvaluationPayloadError, EvaluationSummary
from core.evaluation_parser import parse_evaluation_detail
from core.evaluation_payload import build_submit_payload
```

Replace `extract_evaluation_payload` body with:

```python
def extract_evaluation_payload(
    self, html_content: str, scenario: str = "scenario_98"
):
    """
    从评教详情页的HTML中解析数据，并根据指定的打分策略生成请求体。
    """
    if scenario not in self.scoring_strategies:
        return {
            "error": f"无效的打分策略: {scenario}。可用策略: {list(self.scoring_strategies.keys())}"
        }

    try:
        summary = EvaluationSummary(
            id="0",
            course_name="未知课程",
            teacher_name="未知教师",
            row={"操作": {"href": self.url.replace("http://zhjw.qfnu.edu.cn", "")}},
        )
        detail = parse_evaluation_detail(html_content, summary, href=summary.row["操作"]["href"])
        grades = self.scoring_strategies[scenario]["grades"]
        if len(grades) != len(detail.indicators):
            return {
                "error": f"打分策略 '{scenario}' 的等级列表长度 ({len(grades)}) 与页面指标数量 ({len(detail.indicators)}) 不匹配。"
            }

        selections: dict[str, str] = {}
        for index, indicator in enumerate(detail.indicators):
            selected_grade = grades[index]
            matched = next((option for option in indicator.options if option.label == selected_grade), None)
            if not matched:
                return {
                    "error": f"指标 {indicator.id} 没有名为 '{selected_grade}' 的等级。可用等级: {[option.label for option in indicator.options]}"
                }
            selections[indicator.id] = matched.option_id

        return build_submit_payload(detail, selections)
    except EvaluationPayloadError as error:
        return {"error": str(error)}
    except Exception as error:
        return {"error": f"处理HTML时发生未知错误: {error}"}
```

- [ ] **Step 5: Run CLI adapter and core tests**

Run:

```bash
pytest tests/test_cli_adapters.py tests/test_evaluation_parser.py tests/test_evaluation_scoring_payload.py -v
```

Expected: all tests PASS.

- [ ] **Step 6: Run all Python tests**

Run:

```bash
pytest -v
```

Expected: all tests PASS.

- [ ] **Step 7: Commit task changes when commits are authorized**

```bash
git add core/xspj_list.py core/xspj_save.py tests/test_cli_adapters.py
git commit -m "refactor: share evaluation core in cli adapters"
```

---

### Task 6: Improve Frontend API Error Handling and Session Expiry Flow

**Files:**
- Modify: `frontend/src/services/api.ts`
- Modify: `frontend/src/views/LoginView.vue`
- Modify: `frontend/src/views/EvaluationListView.vue`
- Modify: `frontend/src/views/EvaluationDetailView.vue`

**Interfaces:**
- Consumes: unchanged backend HTTP status codes and JSON error shape `{ detail: string }`.
- Produces:
  - `ApiError extends Error` with `status: number`.
  - `clearSessionId() -> void`.
  - `isSessionExpiredError(error: unknown) -> boolean`.

- [ ] **Step 1: Update frontend API service types and error handling**

In `frontend/src/services/api.ts`, add this code above `request<T>`:

```ts
export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}
```

Replace `request<T>` with:

```ts
async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.detail || "请求失败", response.status);
  }
  return response.json() as Promise<T>;
}
```

Add these functions below `setSessionId`:

```ts
export function clearSessionId() {
  localStorage.removeItem("qfnu_session_id");
}

export function isSessionExpiredError(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 404);
}
```

- [ ] **Step 2: Preserve login form values on captcha errors**

In `frontend/src/views/LoginView.vue`, update imports:

```ts
import { createSession, ensureSession, fetchCaptcha, login } from "../services/api";
```

Keep the existing `submitLogin` catch block behavior but verify it calls `await loadCaptcha(false);` and does not clear `account.value` or `password.value`.

- [ ] **Step 3: Handle expired session in list view**

In `frontend/src/views/EvaluationListView.vue`, replace the API import with:

```ts
import {
  clearSessionId,
  getSessionId,
  isSessionExpiredError,
  listEvaluations,
  type EvaluationSummary,
} from "../services/api";
```

Replace the `catch` block in `loadCourses` with:

```ts
  } catch (error) {
    if (isSessionExpiredError(error)) {
      clearSessionId();
      showFailToast("会话已过期，请重新登录");
      router.replace("/login");
      return;
    }
    showFailToast((error as Error).message);
  } finally {
```

- [ ] **Step 4: Handle expired session in detail view**

In `frontend/src/views/EvaluationDetailView.vue`, update the API import:

```ts
import {
  buildPreset,
  clearSessionId,
  getEvaluationDetail,
  getSessionId,
  isSessionExpiredError,
  submitEvaluation,
  type EvaluationDetail,
} from "../services/api";
```

In `loadDetail`, `applyPreset`, and `confirmSubmit`, use this catch pattern:

```ts
  } catch (error) {
    if (isSessionExpiredError(error)) {
      clearSessionId();
      showFailToast("会话已过期，请重新登录");
      router.replace("/login");
      return;
    }
    showFailToast((error as Error).message);
  } finally {
```

For `applyPreset`, there is no `finally`; use:

```ts
  } catch (error) {
    if (isSessionExpiredError(error)) {
      clearSessionId();
      showFailToast("会话已过期，请重新登录");
      router.replace("/login");
      return;
    }
    showFailToast((error as Error).message);
  }
```

- [ ] **Step 5: Run frontend type/build check**

Run:

```bash
cd frontend && npm run build
```

Expected: build succeeds with `vue-tsc -b && vite build`.

- [ ] **Step 6: Commit task changes when commits are authorized**

```bash
git add frontend/src/services/api.ts frontend/src/views/LoginView.vue frontend/src/views/EvaluationListView.vue frontend/src/views/EvaluationDetailView.vue
git commit -m "feat: improve web session error handling"
```

---

### Task 7: Add Web Submission Summary and Status Refresh

**Files:**
- Modify: `frontend/src/services/api.ts`
- Modify: `frontend/src/views/EvaluationListView.vue`
- Modify: `frontend/src/views/EvaluationDetailView.vue`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Consumes: `EvaluationDetail.indicators`, `selections`, and existing router navigation.
- Produces: detail-page confirmation dialog with course, teacher, total score, every selected indicator option and score; list page reload on successful submit.

- [ ] **Step 1: Add selected option summary computed value**

In `frontend/src/views/EvaluationDetailView.vue`, add this computed value after `selectedTotal`:

```ts
const selectedOptionSummaries = computed(() => {
  if (!detail.value) return [];
  return detail.value.indicators.map((indicator, index) => {
    const selected = selections.value[indicator.id];
    const option = indicator.options.find((item) => item.option_id === selected);
    return {
      index: index + 1,
      title: indicator.title,
      label: option?.label || "未选择",
      score: option?.score ?? 0,
    };
  });
});
```

- [ ] **Step 2: Replace confirm dialog message with full summary HTML**

In `confirmSubmit`, before `await showConfirmDialog`, add:

```ts
  const summaryHtml = selectedOptionSummaries.value
    .map(
      (item) =>
        `<li><strong>${item.index}. ${item.title}</strong><span>${item.label}（${item.score} 分）</span></li>`,
    )
    .join("");
```

Replace the existing `showConfirmDialog` call with:

```ts
  await showConfirmDialog({
    title: "确认提交",
    message: `
      <div class="submit-summary-dialog">
        <p><strong>课程：</strong>${detail.value.course_name}</p>
        <p><strong>教师：</strong>${detail.value.teacher_name}</p>
        <p><strong>总分：</strong>${selectedTotal.value.toFixed(2)}</p>
        <ol>${summaryHtml}</ol>
      </div>
    `,
    allowHtml: true,
  });
```

- [ ] **Step 3: Make successful submit trigger list refresh**

In `confirmSubmit`, replace:

```ts
      router.replace("/evaluations");
```

with:

```ts
      router.replace({ path: "/evaluations", query: { refreshedAt: String(Date.now()) } });
```

In `frontend/src/views/EvaluationListView.vue`, update imports:

```ts
import { onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
```

Add:

```ts
const route = useRoute();
```

Add this after `onMounted(loadCourses);`:

```ts
watch(
  () => route.query.refreshedAt,
  () => {
    if (route.name !== undefined || route.path === "/evaluations") {
      loadCourses();
    }
  },
);
```

- [ ] **Step 4: Update safer button copy**

In `frontend/src/views/EvaluationDetailView.vue`, replace submit bar button text:

```vue
button-text="查看并确认提交"
```

- [ ] **Step 5: Add scrollable summary styles**

Append to `frontend/src/styles.css`:

```css
.submit-summary-dialog {
  max-height: 56vh;
  overflow-y: auto;
  text-align: left;
  line-height: 1.5;
}

.submit-summary-dialog p {
  margin: 0 0 8px;
}

.submit-summary-dialog ol {
  margin: 8px 0 0;
  padding-left: 18px;
}

.submit-summary-dialog li {
  margin-bottom: 8px;
}

.submit-summary-dialog li span {
  display: block;
  color: #6f5a48;
  font-size: 13px;
}
```

- [ ] **Step 6: Run frontend build**

Run:

```bash
cd frontend && npm run build
```

Expected: build succeeds.

- [ ] **Step 7: Commit task changes when commits are authorized**

```bash
git add frontend/src/views/EvaluationDetailView.vue frontend/src/views/EvaluationListView.vue frontend/src/styles.css
git commit -m "feat: add web submit summary and refresh"
```

---

### Task 8: Final Validation and Documentation Check

**Files:**
- Verify: all modified files
- Optionally modify: `README.md` only if commands in README no longer match actual behavior

**Interfaces:**
- Consumes: all previous task outputs.
- Produces: verified P1/P2/P3 implementation with green tests and build.

- [ ] **Step 1: Run all Python tests**

Run:

```bash
pytest -v
```

Expected: all tests PASS.

- [ ] **Step 2: Run frontend build**

Run:

```bash
cd frontend && npm run build
```

Expected: build succeeds.

- [ ] **Step 3: Verify CLI entry remains present**

Run:

```bash
python - <<'PY'
from pathlib import Path
text = Path('main.py').read_text(encoding='utf-8')
assert 'if __name__ == "__main__"' in text
assert 'LoginManager' in text
assert 'XspjList' in text
assert 'XspjSave' in text
print('CLI entry verified')
PY
```

Expected: prints `CLI entry verified`.

- [ ] **Step 4: Verify Web API route paths remain present**

Run:

```bash
python - <<'PY'
from pathlib import Path
text = Path('backend/main.py').read_text(encoding='utf-8')
for route in [
    '/api/sessions',
    '/api/sessions/{session_id}/captcha',
    '/api/sessions/{session_id}/login',
    '/api/sessions/{session_id}/evaluations',
    '/api/sessions/{session_id}/evaluations/{course_id}',
    '/api/sessions/{session_id}/evaluations/{course_id}/preset',
    '/api/sessions/{session_id}/evaluations/{course_id}/submit',
]:
    assert route in text, route
print('API routes verified')
PY
```

Expected: prints `API routes verified`.

- [ ] **Step 5: Inspect git diff for accidental secrets or generated artifacts**

Run:

```bash
git diff -- . ':(exclude)frontend/dist' | grep -E "USER_PASSWORD=.+|password.+实际|账号.+实际|BEGIN PRIVATE KEY" || true
```

Expected: no output.

- [ ] **Step 6: Check working tree summary**

Run:

```bash
git status --short
```

Expected: only intentional source, test, docs, and config changes are listed. `frontend/dist` should not be committed unless it was already tracked.

- [ ] **Step 7: Commit final validation changes when commits are authorized**

If README was changed in this task:

```bash
git add README.md
git commit -m "docs: align evaluation refactor instructions"
```

If README was not changed, skip this commit step.

---

## Self-Review

- Spec coverage: P1 is covered by Tasks 1-4 and 8; P2 is covered by Tasks 2-5; P3 is covered by Tasks 6-7; validation is covered by Task 8.
- Placeholder scan: no unresolved placeholders or unspecified edge handling remains in the plan.
- Type consistency: parser returns dataclasses, scoring/payload consume dataclasses, backend converts dataclasses to dicts through `to_summary_dict` and `to_detail_dict`, frontend consumes unchanged API response shapes.
