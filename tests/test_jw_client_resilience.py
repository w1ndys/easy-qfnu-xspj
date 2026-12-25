from collections import deque
import logging
from pathlib import Path

import pytest
import requests

import backend.services.jw_client as jw_client_module
from backend.services.jw_client import (
    JwClient,
    JwClientError,
    JwSessionExpiredError,
    JwUpstreamError,
)
from core.evaluation_models import EvaluationSummary
from core.evaluation_parser import parse_evaluation_detail
from core.evaluation_scoring import default_selections


BASE_URL = "http://zhjw.qfnu.edu.cn"
XSPJ_PATH = "?pj0502id=batch-1&pj01id=&xnxq01id=2026-2027-1"
XSPJ_FIND_HTML = (
    f'<a href="/jsxsd/xspj/xspj_list.do{XSPJ_PATH}" '
    'title="点击进入评价">进入评价</a>'
)
TEXT_EVALUATION_REQUIRED_MESSAGE = "无法提交，请先返回填写文字评价建议并保存"
TEXT_EVALUATION_PARAMS = {
    "pj0502id": "batch-1",
    "pj05id": "form-1",
    "pj02id": "course-1",
    "pj01id": "teacher-filter",
    "pj03id": "student-1",
}
FIXTURES = Path(__file__).parent / "fixtures"
LIST_HTML = (FIXTURES / "evaluation_list.html").read_text().replace(
    "页次：1/2", "页次：1/1"
)


def make_response(status_code: int, text: str = "") -> requests.Response:
    response = requests.Response()
    response.status_code = status_code
    response._content = text.encode("utf-8")
    response.url = f"{BASE_URL}/jsxsd/xspj/xspj_list.do{XSPJ_PATH}"
    return response


def test_extract_alert_message_preserves_course_ratio_prompt():
    message = JwClient._extract_alert_message(
        '<script>alert("90分以上的课程不能超过总课程量的40%");</script>'
    )

    assert message == "90分以上的课程不能超过总课程量的40%"


class FakeSession:
    def __init__(self, responses: list[requests.Response | Exception]) -> None:
        self.headers: dict[str, str] = {}
        self.responses = deque(responses)
        self.calls: list[tuple[str, str, dict]] = []

    def get(self, url: str, **kwargs) -> requests.Response:
        self.calls.append(("GET", url, kwargs))
        outcome = self.responses.popleft()
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def post(self, url: str, **kwargs) -> requests.Response:
        self.calls.append(("POST", url, kwargs))
        outcome = self.responses.popleft()
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def install_session(client: JwClient, responses: list) -> FakeSession:
    session = FakeSession(responses)
    client.session = session
    return session


def test_list_requests_match_browser_referer_and_query():
    client = JwClient()
    session = install_session(
        client,
        [
            make_response(200, XSPJ_FIND_HTML),
            make_response(200, LIST_HTML),
        ],
    )

    courses = client.list_evaluations()

    assert len(courses) == 2
    assert courses[0]["status"] == "未评"
    assert courses[1]["status"] == "已提交"
    assert session.calls[0][1] == f"{BASE_URL}/jsxsd/xspj/xspj_find.do"
    assert session.calls[0][2]["headers"]["Referer"] == (
        f"{BASE_URL}/jsxsd/framework/xsMain.jsp"
    )
    assert session.calls[0][2]["headers"]["Upgrade-Insecure-Requests"] == "1"
    assert session.calls[1][1] == f"{BASE_URL}/jsxsd/xspj/xspj_list.do{XSPJ_PATH}"
    assert session.calls[1][2]["headers"]["Referer"] == (
        f"{BASE_URL}/jsxsd/xspj/xspj_find.do"
    )
    assert session.calls[1][2]["headers"]["Upgrade-Insecure-Requests"] == "1"


def test_list_can_include_scores_parsed_from_checked_evaluation_options():
    client = JwClient()
    assessed_detail = (FIXTURES / "evaluation_detail_assessed.html").read_text()
    session = install_session(
        client,
        [
            make_response(200, XSPJ_FIND_HTML),
            make_response(200, LIST_HTML),
            make_response(200, assessed_detail),
        ],
    )

    courses = client.list_evaluations(include_scores=True)

    assert [course["status"] for course in courses] == ["未评", "已提交"]
    assert [course["evaluated_score"] for course in courses] == [None, 15.0]
    assert session.calls[2][1] == (
        f"{BASE_URL}/jsxsd/xspj/xspj_edit.do?key=b"
    )


def test_list_retries_404_and_refetches_batch_path(monkeypatch):
    sleeps: list[float] = []
    monkeypatch.setattr(jw_client_module.time, "sleep", sleeps.append)
    client = JwClient()
    session = install_session(
        client,
        [
            make_response(404),
            make_response(200, XSPJ_FIND_HTML),
            make_response(404),
            make_response(200, XSPJ_FIND_HTML),
            make_response(200, LIST_HTML),
        ],
    )

    courses = client.list_evaluations()

    assert len(courses) == 2
    assert sleeps == [0.8, 1.8]
    get_urls = [url for method, url, _ in session.calls if method == "GET"]
    assert get_urls == [
        f"{BASE_URL}/jsxsd/xspj/xspj_find.do",
        f"{BASE_URL}/jsxsd/xspj/xspj_find.do",
        f"{BASE_URL}/jsxsd/xspj/xspj_list.do{XSPJ_PATH}",
        f"{BASE_URL}/jsxsd/xspj/xspj_find.do",
        f"{BASE_URL}/jsxsd/xspj/xspj_list.do{XSPJ_PATH}",
    ]


def test_list_retries_timeout_then_succeeds(monkeypatch):
    sleeps: list[float] = []
    monkeypatch.setattr(jw_client_module.time, "sleep", sleeps.append)
    client = JwClient()
    install_session(
        client,
        [
            requests.Timeout("timed out"),
            make_response(200, XSPJ_FIND_HTML),
            make_response(200, LIST_HTML),
        ],
    )

    courses = client.list_evaluations()

    assert len(courses) == 2
    assert sleeps == [0.8]


def test_list_raises_session_expired_after_retries_when_login_check_fails(
    monkeypatch,
):
    monkeypatch.setattr(jw_client_module.time, "sleep", lambda _: None)
    client = JwClient()
    session = install_session(
        client,
        [
            make_response(404),
            make_response(404),
            make_response(404),
            make_response(200, "<html>用户登录</html>"),
        ],
    )

    with pytest.raises(JwSessionExpiredError, match="登录已过期，请重新登录"):
        client.list_evaluations()

    assert session.calls[-1][1] == f"{BASE_URL}/jsxsd/framework/xsMain.jsp"
    assert len(session.calls) == 4


def test_list_raises_upstream_error_after_retries_when_login_check_succeeds(
    monkeypatch,
    caplog,
):
    monkeypatch.setattr(jw_client_module.time, "sleep", lambda _: None)
    client = JwClient()
    install_session(
        client,
        [
            make_response(404),
            make_response(404),
            make_response(404),
            make_response(200, "<html>学生主页</html>"),
        ],
    )

    with caplog.at_level(
        logging.WARNING,
        logger="backend.services.jw_client",
    ):
        with pytest.raises(
            JwUpstreamError,
            match="教务系统暂时不可用，请稍后重试",
        ):
            client.list_evaluations()

    assert "stage=xspj_list" in caplog.text
    assert "attempt=3 max_attempts=3" in caplog.text
    assert "error_type=HTTPError" in caplog.text
    assert "upstream_status=404" in caplog.text
    assert "outcome=upstream_unavailable" in caplog.text
    assert "zhjw.qfnu.edu.cn" not in caplog.text
    assert "cookie" not in caplog.text.lower()


def test_login_probe_failure_logs_safe_diagnostics(monkeypatch, caplog):
    client = JwClient()
    install_session(
        client,
        [
            requests.Timeout(
                "http://zhjw.qfnu.edu.cn cookie=secret token=should-not-leak"
            )
        ],
    )

    with caplog.at_level(
        logging.WARNING,
        logger="backend.services.jw_client",
    ):
        with pytest.raises(JwUpstreamError):
            client.check_login_status()

    assert "jw_login_probe_failed stage=login_status" in caplog.text
    assert "error_type=Timeout" in caplog.text
    assert "outcome=probe_unavailable" in caplog.text
    assert "zhjw.qfnu.edu.cn" not in caplog.text
    assert "cookie=secret" not in caplog.text
    assert "token=should-not-leak" not in caplog.text


def test_login_http_error_logs_sanitized_upstream_body(caplog):
    client = JwClient()
    install_session(
        client,
        [
            make_response(
                500,
                "<html><body>系统维护 token=secret-token cookie=secret-cookie "
                "13800138000 abcdefghijklmnopqrstuvwxyz123456</body></html>",
            )
        ],
    )

    with caplog.at_level(
        logging.WARNING,
        logger="backend.services.jw_client",
    ):
        with pytest.raises(requests.HTTPError):
            client.login("a", "p", "0000")

    assert "jw_login_request_failed stage=login_submit" in caplog.text
    assert "upstream_status=500" in caplog.text
    assert "body_preview=" in caplog.text
    assert "系统维护" in caplog.text
    assert "token=<redacted>" in caplog.text
    assert "cookie=<redacted>" in caplog.text
    assert "secret-token" not in caplog.text
    assert "secret-cookie" not in caplog.text
    assert "13800138000" not in caplog.text
    assert "abcdefghijklmnopqrstuvwxyz123456" not in caplog.text
    assert "zhjw.qfnu.edu.cn" not in caplog.text


def test_login_probe_unexpected_status_logs_sanitized_body(caplog):
    client = JwClient()
    install_session(
        client,
        [
            make_response(
                404,
                "<html>身份页面异常 token=secret-token cookie=secret-cookie</html>",
            )
        ],
    )

    with caplog.at_level(
        logging.WARNING,
        logger="backend.services.jw_client",
    ):
        with pytest.raises(JwUpstreamError):
            client.check_login_status()

    assert "jw_login_probe_unexpected stage=login_status" in caplog.text
    assert "outcome=unexpected_status" in caplog.text
    assert "upstream_status=404" in caplog.text
    assert "body_preview=" in caplog.text
    assert "身份页面异常" in caplog.text
    assert "secret-token" not in caplog.text
    assert "secret-cookie" not in caplog.text
    assert "zhjw.qfnu.edu.cn" not in caplog.text


def test_submit_does_not_retry_upstream_write():
    client = JwClient()
    summary = EvaluationSummary(
        id="0",
        course_name="匿名课程 A",
        teacher_name="匿名教师 A",
        status="未评",
        row={},
    )
    detail = parse_evaluation_detail(
        (FIXTURES / "evaluation_detail.html").read_text(),
        summary,
        href="/jsxsd/xspj/xspj_edit.do?key=a",
    )
    client.courses = [summary]
    client.detail_cache["0"] = detail
    session = install_session(client, [make_response(503)])

    with pytest.raises(requests.HTTPError):
        client.submit_evaluation("0", default_selections(detail))

    assert len(session.calls) == 1
    assert session.calls[0][0] == "POST"
    assert session.calls[0][1] == f"{BASE_URL}/jsxsd/xspj/xspj_save.do"


def test_submit_fills_text_evaluation_and_retries_when_upstream_requires_it():
    client = JwClient()
    session = install_session(
        client,
        [
            make_response(200, XSPJ_FIND_HTML),
            make_response(200, LIST_HTML),
            make_response(200, f"alert('{TEXT_EVALUATION_REQUIRED_MESSAGE}')"),
            make_response(200, "alert('保存成功')"),
            make_response(200, "alert('保存成功')"),
        ],
    )
    client.list_evaluations()
    assert client.text_evaluation_params["pj01id"] == "teacher-filter"
    summary = client.courses[0]
    detail = parse_evaluation_detail(
        (FIXTURES / "evaluation_detail.html").read_text(),
        summary,
        href="/jsxsd/xspj/xspj_edit.do?key=a",
    )
    client.detail_cache["0"] = detail

    message = client.submit_evaluation("0", default_selections(detail))

    assert message == "保存成功"
    post_calls = session.calls[2:]
    assert [url for _, url, _ in post_calls] == [
        f"{BASE_URL}/jsxsd/xspj/xspj_save.do",
        f"{BASE_URL}/jsxsd/xspj/toSavepj03wjpj.do",
        f"{BASE_URL}/jsxsd/xspj/xspj_save.do",
    ]
    assert post_calls[1][2]["data"] == {
        **TEXT_EVALUATION_PARAMS,
        "jynr": "A.",
        "pageIndex": "1",
    }


def test_submit_raises_when_text_evaluation_save_fails():
    client = JwClient()
    summary = EvaluationSummary(
        id="0",
        course_name="匿名课程 A",
        teacher_name="匿名教师 A",
        status="未评",
        row={},
    )
    detail = parse_evaluation_detail(
        (FIXTURES / "evaluation_detail.html").read_text(),
        summary,
        href="/jsxsd/xspj/xspj_edit.do?key=a",
    )
    client.courses = [summary]
    client.detail_cache["0"] = detail
    client.text_evaluation_params = TEXT_EVALUATION_PARAMS.copy()
    session = install_session(
        client,
        [
            make_response(200, f"alert('{TEXT_EVALUATION_REQUIRED_MESSAGE}')"),
            make_response(200, "alert('保存失败')"),
        ],
    )

    with pytest.raises(JwClientError, match="文字评价建议保存失败：保存失败"):
        client.submit_evaluation("0", default_selections(detail))

    assert [url for _, url, _ in session.calls] == [
        f"{BASE_URL}/jsxsd/xspj/xspj_save.do",
        f"{BASE_URL}/jsxsd/xspj/toSavepj03wjpj.do",
    ]


def test_submit_retries_score_only_once_when_upstream_still_rejects():
    client = JwClient()
    summary = EvaluationSummary(
        id="0",
        course_name="匿名课程 A",
        teacher_name="匿名教师 A",
        status="未评",
        row={},
    )
    detail = parse_evaluation_detail(
        (FIXTURES / "evaluation_detail.html").read_text(),
        summary,
        href="/jsxsd/xspj/xspj_edit.do?key=a",
    )
    client.courses = [summary]
    client.detail_cache["0"] = detail
    client.text_evaluation_params = TEXT_EVALUATION_PARAMS.copy()
    session = install_session(
        client,
        [
            make_response(200, f"alert('{TEXT_EVALUATION_REQUIRED_MESSAGE}')"),
            make_response(200, "alert('保存成功')"),
            make_response(200, f"alert('{TEXT_EVALUATION_REQUIRED_MESSAGE}')"),
        ],
    )

    message = client.submit_evaluation("0", default_selections(detail))

    assert message == TEXT_EVALUATION_REQUIRED_MESSAGE
    assert [url for _, url, _ in session.calls] == [
        f"{BASE_URL}/jsxsd/xspj/xspj_save.do",
        f"{BASE_URL}/jsxsd/xspj/toSavepj03wjpj.do",
        f"{BASE_URL}/jsxsd/xspj/xspj_save.do",
    ]


def test_submit_rejects_missing_text_evaluation_params_without_extra_requests():
    client = JwClient()
    summary = EvaluationSummary(
        id="0",
        course_name="匿名课程 A",
        teacher_name="匿名教师 A",
        status="未评",
        row={},
    )
    detail = parse_evaluation_detail(
        (FIXTURES / "evaluation_detail.html").read_text(),
        summary,
        href="/jsxsd/xspj/xspj_edit.do?key=a",
    )
    client.courses = [summary]
    client.detail_cache["0"] = detail
    session = install_session(
        client,
        [make_response(200, f"alert('{TEXT_EVALUATION_REQUIRED_MESSAGE}')")],
    )

    with pytest.raises(JwClientError, match="文字评价所需参数不完整"):
        client.submit_evaluation("0", default_selections(detail))

    assert [url for _, url, _ in session.calls] == [
        f"{BASE_URL}/jsxsd/xspj/xspj_save.do",
    ]
