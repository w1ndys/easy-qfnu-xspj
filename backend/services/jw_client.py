import base64
import logging
import re
import time
from dataclasses import replace
from html import unescape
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
from core.evaluation_scoring import calculate_total, saved_selections
from backend.services.upstream_diagnostics import (
    response_content_type,
    safe_body_preview,
    safe_location_path,
    upstream_status_code,
)

logger = logging.getLogger(__name__)


class JwClientError(Exception):
    pass


class JwSessionExpiredError(Exception):
    pass


class JwUpstreamError(Exception):
    pass


XSPJ_GET_MAX_ATTEMPTS = 3
XSPJ_RETRY_DELAYS_SECONDS = (0.8, 1.8)
RETRYABLE_UPSTREAM_STATUS_CODES = frozenset({404, 408, 500, 502, 503, 504})
TEXT_EVALUATION_REQUIRED_MESSAGE = "无法提交，请先返回填写文字评价建议并保存"
TEXT_EVALUATION_HIDDEN_PARAM_NAMES = (
    "pj0502id",
    "pj05id",
    "pj02id",
    "pj01id",
    "pj03id",
)
TEXT_EVALUATION_DEFAULT_CONTENT = "A."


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
        self.text_evaluation_params: dict[str, str] = {}

    def fetch_captcha(self) -> str:
        self.session.get(f"{self.base_url}/jsxsd/", timeout=10).raise_for_status()
        response = self.session.get(
            f"{self.base_url}/jsxsd/verifycode.servlet", timeout=10
        )
        try:
            response.raise_for_status()
        except requests.HTTPError:
            logger.warning(
                "jw_captcha_request_failed stage=captcha_fetch error_type=%s "
                "upstream_status=%s content_type=%s body_preview=%s",
                "HTTPError",
                upstream_status_code(response),
                response_content_type(response),
                safe_body_preview(response),
            )
            raise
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
        try:
            response.raise_for_status()
        except requests.HTTPError:
            logger.warning(
                "jw_login_request_failed stage=login_submit error_type=%s "
                "upstream_status=%s content_type=%s body_preview=%s",
                "HTTPError",
                upstream_status_code(response),
                response_content_type(response),
                safe_body_preview(response),
            )
            raise
        if "验证码错误" in response.text:
            raise JwClientError("验证码错误，请刷新后重试")
        if "密码错误" in response.text:
            raise JwClientError("账号或密码错误")
        if not self.check_login_status():
            raise JwClientError("登录失败，请检查账号、密码和验证码")

    def check_login_status(self) -> bool:
        status = self._probe_login_status()
        if status is None:
            logger.warning(
                "jw_upstream_final stage=login_status outcome=probe_unavailable"
            )
            raise JwUpstreamError("教务系统暂时不可用，请稍后重试")
        return status

    def list_evaluations(self, include_scores: bool = False) -> list[dict]:
        response = self._get_xspj_list_response()
        url = f"{self.base_url}/jsxsd/xspj/xspj_list.do{self.xspj_path}"
        rows = extract_table_rows(response.text)
        form_data = extract_form_data(response.text)
        self.text_evaluation_params = self._extract_text_evaluation_params(form_data)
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
        if include_scores:
            self._populate_evaluated_scores()
        return [to_summary_dict(summary) for summary in self.courses]

    def _populate_evaluated_scores(self) -> None:
        for index, summary in enumerate(self.courses):
            if summary.status not in {"已评", "已提交"}:
                continue
            try:
                self.get_evaluation_detail(summary.id)
            except (JwClientError, ValueError, requests.RequestException) as error:
                logger.warning(
                    "evaluation_score_unavailable course_index=%d error_type=%s "
                    "upstream_status=%s body_preview=%s",
                    index,
                    type(error).__name__,
                    upstream_status_code(error),
                    safe_body_preview(getattr(error, "response", None)),
                )
                continue

            detail = self.detail_cache[summary.id]
            selections = saved_selections(detail)
            if len(selections) != len(detail.indicators):
                continue
            self.courses[index] = replace(
                summary,
                evaluated_score=calculate_total(detail.indicators, selections),
            )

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

        message = self._post_evaluation_submission(payload)
        if TEXT_EVALUATION_REQUIRED_MESSAGE not in message:
            return message

        self._save_text_evaluation()
        return self._post_evaluation_submission(payload)

    def _post_evaluation_submission(self, payload: dict) -> str:
        response = self.session.post(
            f"{self.base_url}/jsxsd/xspj/xspj_save.do", data=payload, timeout=10
        )
        response.raise_for_status()
        return self._extract_alert_message(response.text)

    def _save_text_evaluation(self) -> None:
        missing_params = [
            name
            for name in TEXT_EVALUATION_HIDDEN_PARAM_NAMES
            if name not in self.text_evaluation_params
        ]
        if missing_params:
            raise JwClientError("文字评价所需参数不完整，请返回课程列表刷新后重试")

        payload = {
            **self.text_evaluation_params,
            "jynr": TEXT_EVALUATION_DEFAULT_CONTENT,
            "pageIndex": "1",
        }
        response = self.session.post(
            f"{self.base_url}/jsxsd/xspj/toSavepj03wjpj.do",
            data=payload,
            timeout=10,
        )
        response.raise_for_status()
        message = self._extract_alert_message(response.text)
        if "保存成功" not in message:
            raise JwClientError(f"文字评价建议保存失败：{message or '教务系统未返回结果'}")

    @staticmethod
    def _extract_text_evaluation_params(
        form_data: dict[str, str | list[str]],
    ) -> dict[str, str]:
        params: dict[str, str] = {}
        for name in TEXT_EVALUATION_HIDDEN_PARAM_NAMES:
            value = form_data.get(name)
            if isinstance(value, list):
                value = next((item for item in value if item), "")
            if isinstance(value, str) and value != "":
                params[name] = value
        return params

    @staticmethod
    def _extract_alert_message(response_text: str) -> str:
        match = re.search(
            r"""alert\s*\(\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")\s*\)""",
            response_text,
            re.DOTALL,
        )
        if not match:
            return response_text[:120]
        message = match.group(1) if match.group(1) is not None else match.group(2)
        message = re.sub(r"\\(['\"\\])", r"\1", message)
        return unescape(message.replace("\\n", "\n")).strip()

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
                logger.warning(
                    "jw_upstream_final stage=xspj_find outcome=probe_unavailable"
                )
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
                retryable = _is_retryable_request_error(error)
                logger.warning(
                    "jw_upstream_attempt_failed stage=xspj_list "
                    "attempt=%d max_attempts=%d error_type=%s "
                    "upstream_status=%s retryable=%s body_preview=%s",
                    attempt + 1,
                    XSPJ_GET_MAX_ATTEMPTS,
                    type(error).__name__,
                    upstream_status_code(error),
                    retryable,
                    safe_body_preview(getattr(error, "response", None)),
                )
                if (
                    attempt + 1 < XSPJ_GET_MAX_ATTEMPTS
                    and retryable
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
        login_status = self._probe_login_status()
        if login_status is False:
            logger.warning(
                "jw_upstream_final stage=xspj_list outcome=session_expired "
                "error_type=%s upstream_status=%s",
                type(error).__name__,
                upstream_status_code(error),
            )
            raise JwSessionExpiredError("登录已过期，请重新登录") from error
        logger.warning(
            "jw_upstream_final stage=xspj_list outcome=upstream_unavailable "
            "error_type=%s upstream_status=%s login_status=%s",
            type(error).__name__,
            upstream_status_code(error),
            login_status,
        )
        raise JwUpstreamError("教务系统暂时不可用，请稍后重试") from error

    def _probe_login_status(self) -> bool | None:
        try:
            response = self.session.get(
                f"{self.base_url}/jsxsd/framework/xsMain.jsp",
                timeout=5,
                allow_redirects=False,
            )
        except requests.RequestException as error:
            logger.warning(
                "jw_login_probe_failed stage=login_status error_type=%s "
                "upstream_status=%s",
                type(error).__name__,
                upstream_status_code(error),
            )
            return None

        if response.status_code == 200:
            return "用户登录" not in response.text
        if response.status_code in {301, 302, 303, 307, 308}:
            location = response.headers.get("Location", "")
            if "login" in location.lower():
                return False
            logger.warning(
                "jw_login_probe_unexpected stage=login_status "
                "outcome=redirect_without_login upstream_status=%s "
                "content_type=%s location_path=%s body_preview=%s",
                response.status_code,
                response_content_type(response),
                safe_location_path(response),
                safe_body_preview(response),
            )
            return None
        if response.status_code in {401, 403}:
            return False
        logger.warning(
            "jw_login_probe_unexpected stage=login_status "
            "outcome=unexpected_status upstream_status=%s "
            "content_type=%s location_path=%s body_preview=%s",
            response.status_code,
            response_content_type(response),
            safe_location_path(response),
            safe_body_preview(response),
        )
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
        selections = saved_selections(detail)
        total_score = (
            calculate_total(detail.indicators, selections)
            if selections
            else None
        )
        return to_detail_dict(detail, selections, total_score)
