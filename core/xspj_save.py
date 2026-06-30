# core/xspj_save.py
# 保存打分结果
from core.login import LoginManager
from core.evaluation_models import EvaluationPayloadError, EvaluationSummary
from core.evaluation_parser import parse_evaluation_detail
from core.evaluation_payload import build_submit_payload


class XspjSave(LoginManager):
    def __init__(self, xspj_path: str):
        super().__init__()
        self.url = f"http://zhjw.qfnu.edu.cn{xspj_path}"
        self.save_do_url = f"http://zhjw.qfnu.edu.cn/jsxsd/xspj/xspj_save.do"

        # 定义两种打分策略
        self.scoring_strategies = {
            "scenario_98": {
                "description": "最高得分（98.98分）",
                "grades": ["优", "优", "优", "优", "优", "优", "优", "良", "优", "优"],
            },
            "scenario_89": {
                "description": "90分以下最高分（89.99分）",
                "grades": [
                    "优",
                    "优",
                    "优",
                    "优",
                    "优",
                    "优",
                    "良",
                    "及格",
                    "中",
                    "良",
                ],
            },
            "scenario_clear": {
                "description": "清除限制用的89分策略",
                "grades": [
                    "优",
                    "优",
                    "优",
                    "优",
                    "优",
                    "优",
                    "良",
                    "及格",
                    "中",
                    "良",
                ],
            },
        }

    def get_xspj_save_html(self):
        response = self.session.get(self.url)
        return response.text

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
            detail = parse_evaluation_detail(
                html_content, summary, href=summary.row["操作"]["href"]
            )
            grades = self.scoring_strategies[scenario]["grades"]
            if len(grades) != len(detail.indicators):
                return {
                    "error": f"打分策略 '{scenario}' 的等级列表长度 ({len(grades)}) 与页面指标数量 ({len(detail.indicators)}) 不匹配。"
                }

            selections: dict[str, str] = {}
            for index, indicator in enumerate(detail.indicators):
                selected_grade = grades[index]
                matched = next(
                    (option for option in indicator.options if option.label == selected_grade),
                    None,
                )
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

    def save_do(self, payload: dict):
        """
        发送POST请求保存评教数据

        Args:
            payload (dict): 包含评教数据的字典

        Returns:
            str: 服务器响应文本
        """
        response = self.session.post(self.save_do_url, data=payload)
        return response.text

    def clear_restrictions_with_89(self):
        """
        先用89分策略打分来清除系统限制

        Returns:
            str: 服务器响应文本
        """
        try:
            # 获取评教页面HTML
            html_content = self.get_xspj_save_html()

            # 使用清除限制的策略生成payload
            payload = self.extract_evaluation_payload(html_content, "scenario_clear")

            if "error" in payload:
                return f"清除限制失败: {payload['error']}"

            # 先提交（issubmit=1）而不是保存
            payload["issubmit"] = "1"

            # 发送请求
            response = self.save_do(payload)
            return response

        except Exception as e:
            return f"清除限制时发生异常: {e}"
