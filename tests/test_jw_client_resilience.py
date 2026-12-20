from collections import deque
from pathlib import Path

import pytest
import requests

import backend.services.jw_client as jw_client_module
from backend.services.jw_client import (
    JwClient,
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
    assert sleeps == [0.25, 0.5]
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
    assert sleeps == [0.25]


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

    with pytest.raises(
        JwUpstreamError,
        match="教务系统暂时不可用，请稍后重试",
    ):
        client.list_evaluations()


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
