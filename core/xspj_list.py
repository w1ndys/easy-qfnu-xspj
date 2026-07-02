# core/xspj_list.py
# 根据评价批次ID获取待评价课程列表
from utils.logger import log
from core.login import LoginManager
from core.xspj_find import XspjFind
from core.evaluation_parser import extract_form_data, extract_table_rows, extract_total_pages
import json


class XspjList(LoginManager):
    """传入的内容形如?pj0502id=90FC36409E9645E7973F752FCD15D88A&pj01id=&xnxq01id=2024-2025-2"""

    def __init__(self, xspj_path):
        super().__init__()
        self.url = f"http://zhjw.qfnu.edu.cn/jsxsd/xspj/xspj_list.do{xspj_path}"
        self.xspj_path = xspj_path

    def get_xspj_list(self):
        """获取所有页面的评价列表数据"""
        all_data = []
        page_index = 1

        # 获取第一页数据（GET 返回全部课程含已评，POST 只返回未评）
        response = self.session.get(self.url)
        first_page_data = extract_table_to_json(response.text)

        if isinstance(first_page_data, str):
            first_page_list = json.loads(first_page_data)
        else:
            first_page_list = first_page_data

        # 检查是否有错误
        if isinstance(first_page_list, dict) and "error" in first_page_list:
            log.error(f"获取第一页数据失败: {first_page_list['error']}")
            return json.dumps(first_page_list, ensure_ascii=False, indent=4)

        all_data.extend(first_page_list)
        log.info(f"获取第{page_index}页数据成功，本页{len(first_page_list)}条数据")

        # 解析总页数
        total_pages = self._extract_total_pages(response.text)
        log.info(f"检测到总共{total_pages}页数据")

        # 如果有多页，继续获取后续页面
        if total_pages > 1:
            # 解析第一页的表单数据，用于后续POST请求
            form_data = self._extract_form_data(response.text)

            for page_index in range(2, total_pages + 1):
                page_data = self._get_page_data(page_index, form_data)
                if page_data:
                    all_data.extend(page_data)
                    log.info(
                        f"获取第{page_index}页数据成功，本页{len(page_data)}条数据"
                    )
                else:
                    log.warning(f"获取第{page_index}页数据失败")

        log.info(f"获取评价列表成功，总共{len(all_data)}条数据")
        return json.dumps(all_data, indent=4, ensure_ascii=False)

    def _extract_total_pages(self, html_content):
        """从HTML中提取总页数"""
        total_pages = extract_total_pages(html_content)
        log.debug(f"从页面解析到总页数: {total_pages}")
        return total_pages

    def _get_total_pages_by_iteration(self):
        """通过逐页尝试来确定总页数"""
        # 这是一个备用方法，当无法直接解析总页数时使用
        # 由于这种方法效率较低，优先使用直接解析的方法
        return 1

    def _extract_form_data(self, html_content):
        """从HTML中提取表单数据"""
        form_data = extract_form_data(html_content)
        log.debug(f"提取到的表单数据: {form_data}")
        return form_data

    def _get_page_data(self, page_index, base_form_data):
        """获取指定页的数据"""
        # 复制基础表单数据
        form_data = base_form_data.copy()
        form_data["pageIndex"] = str(page_index)

        # 处理多值字段（如pj01id）
        post_data = []
        for key, value in form_data.items():
            if isinstance(value, list):
                for v in value:
                    post_data.append(f"{key}={v}")
            else:
                post_data.append(f"{key}={value}")

        post_data_string = "&".join(post_data)

        try:
            headers = {
                "Content-Type": "application/x-www-form-urlencoded",
                "Referer": self.url,
                "Origin": "http://zhjw.qfnu.edu.cn",
            }

            response = self.session.post(
                self.url, data=post_data_string, headers=headers
            )

            page_data_json = extract_table_to_json(response.text)
            if isinstance(page_data_json, str):
                page_data = json.loads(page_data_json)
            else:
                page_data = page_data_json

            # 检查是否有错误
            if isinstance(page_data, dict) and "error" in page_data:
                log.error(f"获取第{page_index}页数据失败: {page_data['error']}")
                return None

            return page_data

        except Exception as e:
            log.error(f"获取第{page_index}页数据时发生异常: {str(e)}")
            return None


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


if __name__ == "__main__":
    # 初始登录
    login_manager = LoginManager()
    if not login_manager.simulate_login():
        log.error("程序启动失败，无法完成初始登录。")
        exit(0)
    # 获取评价批次ID
    xspj_find = XspjFind()
    xspj_path = xspj_find.get_xspj_path()
    # 获取评价列表
    xspj_list = XspjList(xspj_path)
    xspj_list_json = json.loads(xspj_list.get_xspj_list())
    log.info(
        f"获取评价列表成功，共有{len(xspj_list_json)}条数据，任课老师有：{[item['授课教师'] for item in xspj_list_json]}"
    )
