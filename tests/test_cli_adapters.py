import json
from pathlib import Path

import core.xspj_list as xspj_list_module
from core.xspj_list import XspjList, extract_table_to_json
from core.xspj_save import XspjSave

FIXTURES = Path(__file__).parent / "fixtures"


def test_cli_extract_table_to_json_uses_shared_parser_shape():
    data = json.loads(extract_table_to_json((FIXTURES / "evaluation_list.html").read_text(encoding="utf-8")))

    assert data[0]["课程名称"] == "匿名课程 A"
    assert data[0]["操作"]["href"] == "/jsxsd/xspj/xspj_edit.do?key=a"
    assert data[1]["已评"] == "是"
    assert data[1]["是否提交"] == "是"


def test_cli_xspj_list_delegates_page_helpers_to_shared_parser(monkeypatch):
    calls = {"total_pages": 0, "form_data": 0}

    def fake_total_pages(html_content):
        calls["total_pages"] += 1
        assert html_content == "<html></html>"
        return 3

    def fake_form_data(html_content):
        calls["form_data"] += 1
        assert html_content == "<html></html>"
        return {"pageSize": "15"}

    monkeypatch.setattr(xspj_list_module, "extract_total_pages", fake_total_pages)
    monkeypatch.setattr(xspj_list_module, "extract_form_data", fake_form_data)
    instance = object.__new__(XspjList)

    assert instance._extract_total_pages("<html></html>") == 3
    assert instance._extract_form_data("<html></html>") == {"pageSize": "15"}
    assert calls == {"total_pages": 1, "form_data": 1}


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
