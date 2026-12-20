import base64
import re
import time
from typing import NoReturn

import requests

from core.evaluation_models import (
    EvaluationDetail,
    EvaluationPayloadError,
    EvaluationSummary,
    to_detail_dict,
    to_summary_dict,
)
from core.evaluation_parser import (
    extract_form_data,
    extract_table_rows,
    extract_total_pages,
    parse_evaluation_detail,
    summaries_from_rows,
)
from core.evaluation_payload import build_submit_payload
from core.evaluation_scoring import build_preset as build_score_preset
from core.evaluation_scoring import calculate_total, default_selections


class JwClientError(Exception):
    pass


class JwSessionExpiredError(Exception):
    pass


class JwUpstreamError(Exception):
    pass


XSPJ_GET_MAX_ATTEMPTS = 3
XSPJ_RETRY_DELAYS_SECONDS = (0.25, 0.5)
RETRYABLE_UPSTREAM_STATUS_CODES = frozenset({404, 408, 500, 502, 503, 504})


def _is_retryable_request_error(error: requests.RequestException) -> bool:
    if isinstance(error, (requests.ConnectionError, requests.Timeout)):
        return True
    response = error.response
    return (
        response is not None
        and response.status_code in RETRYABLE_UPSTREAM_STATUS_CODES
    )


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
        self.courses: list[EvaluationSummary] = []
        self.detail_cache: dict[str, EvaluationDetail] = {}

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
        status = self._probe_login_status()
        if status is None:
            raise JwUpstreamError("教务系统暂时不可用，请稍后重试")
        return status

    def list_evaluations(self) -> list[dict]:
        response = self._get_xspj_list_response()
        url = f"{self.base_url}/jsxsd/xspj/xspj_list.do{self.xspj_path}"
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

    def get_evaluation_detail(self, course_id: str) -> dict:
        if course_id in self.detail_cache:
            return self._detail_response(course_id)

        summary = self._get_course_summary(course_id)
        href = summary.row.get("操作", {}).get("href")
        if not href:
            raise JwClientError("未找到课程打分页链接")

        response = self.session.get(f"{self.base_url}{href}", timeout=10)
        response.raise_for_status()
        self.detail_cache[course_id] = parse_evaluation_detail(
            response.text, summary, href=href
        )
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

    def _get_xspj_path(self) -> str:
        response = self.session.get(
            f"{self.base_url}/jsxsd/xspj/xspj_find.do",
            headers=self._navigation_headers(
                f"{self.base_url}/jsxsd/framework/xsMain.jsp"
            ),
            timeout=10,
        )
        response.raise_for_status()
        match = re.search(
            r'<a href="/jsxsd/xspj/xspj_list.do(.*?)" title="点击进入评价">进入评价</a>',
            response.text,
        )
        if not match:
            login_status = self._probe_login_status()
            if login_status is False:
                raise JwSessionExpiredError("登录已过期，请重新登录")
            if login_status is None:
                raise JwUpstreamError("教务系统暂时不可用，请稍后重试")
            raise JwClientError("未找到当前评教批次")
        return match.group(1)

    def _get_xspj_list_response(self) -> requests.Response:
        last_error: requests.RequestException | None = None

        for attempt in range(XSPJ_GET_MAX_ATTEMPTS):
            try:
                xspj_path = self._get_xspj_path()
                url = f"{self.base_url}/jsxsd/xspj/xspj_list.do{xspj_path}"
                # 浏览器使用 GET 访问列表首页（返回全部课程含已评），POST 只返回未评课程
                response = self.session.get(
                    url,
                    headers=self._navigation_headers(
                        f"{self.base_url}/jsxsd/xspj/xspj_find.do"
                    ),
                    timeout=10,
                )
                response.raise_for_status()
                self.xspj_path = xspj_path
                return response
            except requests.RequestException as error:
                last_error = error
                if (
                    attempt + 1 < XSPJ_GET_MAX_ATTEMPTS
                    and _is_retryable_request_error(error)
                ):
                    time.sleep(XSPJ_RETRY_DELAYS_SECONDS[attempt])
                    continue
                break

        if last_error is None:
            raise JwUpstreamError("教务系统暂时不可用，请稍后重试")
        self._raise_list_unavailable(last_error)

    def _raise_list_unavailable(
        self, error: requests.RequestException
    ) -> NoReturn:
        if self._probe_login_status() is False:
            raise JwSessionExpiredError("登录已过期，请重新登录") from error
        raise JwUpstreamError("教务系统暂时不可用，请稍后重试") from error

    def _probe_login_status(self) -> bool | None:
        try:
            response = self.session.get(
                f"{self.base_url}/jsxsd/framework/xsMain.jsp",
                timeout=5,
                allow_redirects=False,
            )
        except requests.RequestException:
            return None

        if response.status_code == 200:
            return "用户登录" not in response.text
        if response.status_code in {301, 302, 303, 307, 308}:
            location = response.headers.get("Location", "")
            if "login" in location.lower():
                return False
        if response.status_code in {401, 403}:
            return False
        return None

    @staticmethod
    def _navigation_headers(referer: str) -> dict[str, str]:
        return {
            "Referer": referer,
            "Upgrade-Insecure-Requests": "1",
        }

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
