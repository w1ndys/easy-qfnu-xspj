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
    submitted = row.get("是否提交") or ""
    evaluated = row.get("已评") or ""
    if submitted == "是":
        status = "已提交"
    elif evaluated == "是":
        status = "已评"
    else:
        status = "未评"

    return EvaluationSummary(
        id=str(index),
        course_name=row.get("课程名称") or row.get("课程") or "未知课程",
        teacher_name=row.get("授课教师") or row.get("教师") or "未知教师",
        status=status,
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
            score = (
                float(score_input.get("value", "0"))
                if score_input and score_input.get("value")
                else 0.0
            )
            options.append(
                EvaluationOption(
                    option_id=option_id,
                    label=label,
                    score=score,
                    selected=radio.has_attr("checked") or radio.has_attr("selected"),
                )
            )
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
