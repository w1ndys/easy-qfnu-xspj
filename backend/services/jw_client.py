import base64
import re

import requests
from bs4 import BeautifulSoup


class JwClientError(Exception):
    pass


class JwClient:
    def __init__(self) -> None:
        self.base_url = "http://zhjw.qfnu.edu.cn"
        self.session = requests.Session()
        self.session.headers.update(
            {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36 Edg/132.0.0.0",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
                "Connection": "keep-alive",
            }
        )
        self.xspj_path: str | None = None
        self.courses: list[dict] = []
        self.detail_cache: dict[str, dict] = {}

    def fetch_captcha(self) -> str:
        self.session.get(f"{self.base_url}/jsxsd/", timeout=10).raise_for_status()
        response = self.session.get(
            f"{self.base_url}/jsxsd/verifycode.servlet", timeout=10
        )
        response.raise_for_status()
        encoded = base64.b64encode(response.content).decode("ascii")
        return f"data:image/jpeg;base64,{encoded}"

    def login(self, account: str, password: str, captcha: str) -> None:
        account_b64 = base64.b64encode(account.encode()).decode()
        password_b64 = base64.b64encode(password.encode()).decode()
        data = {
            "userAccount": "",
            "userPassword": "",
            "RANDOMCODE": captcha,
            "encoded": f"{account_b64}%%%{password_b64}",
        }
        response = self.session.post(
            f"{self.base_url}/jsxsd/xk/LoginToXkLdap",
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Origin": self.base_url,
                "Referer": f"{self.base_url}/",
            },
            data=data,
            timeout=10,
        )
        response.raise_for_status()
        if "验证码错误" in response.text:
            raise JwClientError("验证码错误，请刷新后重试")
        if "密码错误" in response.text:
            raise JwClientError("账号或密码错误")
        if not self.check_login_status():
            raise JwClientError("登录失败，请检查账号、密码和验证码")

    def check_login_status(self) -> bool:
        response = self.session.get(
            f"{self.base_url}/jsxsd/framework/xsMain.jsp",
            timeout=5,
            allow_redirects=False,
        )
        return response.status_code == 200 and "用户登录" not in response.text

    def list_evaluations(self) -> list[dict]:
        self.xspj_path = self._get_xspj_path()
        url = f"{self.base_url}/jsxsd/xspj/xspj_list.do{self.xspj_path}"
        response = self.session.post(url, timeout=10)
        response.raise_for_status()
        rows = self._extract_table(response.text)
        form_data = self._extract_form_data(response.text)
        total_pages = self._extract_total_pages(response.text)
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
            rows.extend(self._extract_table(page_response.text))

        self.courses = rows
        self.detail_cache.clear()
        return [self._summary_from_row(index, row) for index, row in enumerate(rows)]

    def get_evaluation_detail(self, course_id: str) -> dict:
        if course_id in self.detail_cache:
            return self._detail_response(course_id)

        row = self._get_course_row(course_id)
        href = row.get("操作", {}).get("href")
        if not href:
            raise JwClientError("未找到课程打分页链接")

        response = self.session.get(f"{self.base_url}{href}", timeout=10)
        response.raise_for_status()
        parsed = self._parse_detail(response.text)
        parsed["row"] = row
        parsed["href"] = href
        self.detail_cache[course_id] = parsed
        return self._detail_response(course_id)

    def build_preset(self, course_id: str, target_score: int) -> dict:
        detail = self.get_evaluation_detail(course_id)
        totals: dict[int, dict[str, str]] = {0: {}}
        for indicator in detail["indicators"]:
            next_totals: dict[int, dict[str, str]] = {}
            for total, selections in totals.items():
                for option in indicator["options"]:
                    score = int(round(option["score"] * 100))
                    new_total = total + score
                    if new_total not in next_totals:
                        new_selections = selections.copy()
                        new_selections[indicator["id"]] = option["option_id"]
                        next_totals[new_total] = new_selections
            totals = next_totals

        target = target_score * 100
        candidates = [score for score in totals if score <= target and score % 100 == 0]
        if not candidates:
            candidates = [score for score in totals if score % 100 == 0]
        if not candidates:
            candidates = list(totals)
        best_total = min(candidates, key=lambda score: (abs(target - score), -score))
        return {
            "selections": totals[best_total],
            "total_score": best_total / 100,
        }

    def submit_evaluation(self, course_id: str, selections: dict[str, str]) -> str:
        self.get_evaluation_detail(course_id)
        detail = self.detail_cache[course_id]
        payload = detail["static_params"].copy()
        payload["issubmit"] = "1"
        payload["pj06xh"] = detail["indicator_order"]

        for indicator in detail["indicators"]:
            indicator_id = indicator["id"]
            selected_option = selections.get(indicator_id)
            if not selected_option:
                raise JwClientError(f"指标 {indicator['title']} 尚未选择")
            option_ids = {option["option_id"] for option in indicator["options"]}
            if selected_option not in option_ids:
                raise JwClientError(f"指标 {indicator['title']} 的选项无效")
            payload[f"pj0601id_{indicator_id}"] = selected_option
            for option in indicator["options"]:
                payload[f"pj0601fz_{indicator_id}_{option['option_id']}"] = self._score_text(
                    option["score"]
                )

        response = self.session.post(
            f"{self.base_url}/jsxsd/xspj/xspj_save.do", data=payload, timeout=10
        )
        response.raise_for_status()
        match = re.search(r"alert\('(.*)'\)", response.text)
        return match.group(1) if match else response.text[:120]

    def _get_xspj_path(self) -> str:
        response = self.session.get(
            f"{self.base_url}/jsxsd/xspj/xspj_find.do", timeout=10
        )
        response.raise_for_status()
        match = re.search(
            r'<a href="/jsxsd/xspj/xspj_list.do(.*?)" title="点击进入评价">进入评价</a>',
            response.text,
        )
        if not match:
            raise JwClientError("未找到当前评教批次")
        return match.group(1)

    def _extract_table(self, html: str) -> list[dict]:
        soup = BeautifulSoup(html, "lxml")
        table = soup.find("table", id="dataList")
        if not table:
            raise JwClientError("未找到评价列表表格")
        headers = [th.get_text(strip=True) for th in table.find_all("th")]
        rows = []
        for row in table.find_all("tr")[1:]:
            cells = row.find_all("td")
            row_data = {}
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

    def _extract_form_data(self, html: str) -> dict[str, str | list[str]]:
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

    def _extract_total_pages(self, html: str) -> int:
        for pattern in [r"共(\d+)页", r"第\s*\d+\s*/\s*(\d+)\s*页", r"页次：\d+/(\d+)"]:
            match = re.search(pattern, html)
            if match:
                return int(match.group(1))
        return 1

    def _summary_from_row(self, index: int, row: dict) -> dict:
        return {
            "id": str(index),
            "course_name": row.get("课程名称") or row.get("课程") or "未知课程",
            "teacher_name": row.get("授课教师") or row.get("教师") or "未知教师",
            "status": row.get("评价状态") or row.get("状态"),
        }

    def _get_course_row(self, course_id: str) -> dict:
        try:
            index = int(course_id)
            return self.courses[index]
        except (ValueError, IndexError):
            raise JwClientError("课程不存在") from None

    def _parse_detail(self, html: str) -> dict:
        soup = BeautifulSoup(html, "html.parser")
        form = soup.find("form", {"id": "Form1"})
        if not form:
            raise JwClientError("未找到评教表单")

        static_params = {}
        for input_tag in form.find_all("input", {"type": "hidden"}):
            name = input_tag.get("name")
            if name and name != "pj06xh":
                static_params[name] = input_tag.get("value", "")

        indicators = []
        indicator_order = []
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
            options = []
            for radio in options_cell.find_all("input", {"type": "radio"}):
                option_id = radio.get("value", "")
                score_input = radio.find_next_sibling("input", {"type": "hidden"})
                label_text = ""
                if radio.next_sibling:
                    label_text = str(radio.next_sibling).strip()
                label_match = re.search(r"([^()]+)\(([^)]+)\)", label_text)
                label = label_match.group(1).strip() if label_match else label_text or option_id
                score = (
                    float(score_input.get("value", "0"))
                    if score_input and score_input.get("value")
                    else 0.0
                )
                options.append({"option_id": option_id, "label": label, "score": score})
            if options:
                indicators.append({"id": indicator_id, "title": title, "options": options})

        if not indicators:
            raise JwClientError("未解析到评价指标")
        return {
            "static_params": static_params,
            "indicator_order": indicator_order,
            "indicators": indicators,
        }

    def _detail_response(self, course_id: str) -> dict:
        detail = self.detail_cache[course_id]
        summary = self._summary_from_row(int(course_id), detail["row"])
        selections = {
            indicator["id"]: indicator["options"][0]["option_id"]
            for indicator in detail["indicators"]
        }
        return {
            **summary,
            "indicators": detail["indicators"],
            "selections": selections,
            "total_score": self.calculate_total(detail["indicators"], selections),
        }

    def calculate_total(self, indicators: list[dict], selections: dict[str, str]) -> float:
        total = 0.0
        for indicator in indicators:
            selected = selections.get(indicator["id"])
            for option in indicator["options"]:
                if option["option_id"] == selected:
                    total += option["score"]
                    break
        return round(total, 2)

    def _score_text(self, score: float) -> str:
        return f"{score:.2f}".rstrip("0").rstrip(".")
