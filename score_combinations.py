from collections import defaultdict
from itertools import product
import argparse


INDICATORS = [
    ("师德师风", [("优秀", 1000), ("良好", 800), ("中等", 700), ("及格", 600), ("不及格", 400)]),
    ("教学准备", [("优秀", 1000), ("良好", 800), ("中等", 700), ("及格", 600), ("不及格", 400)]),
    ("内容质量", [("优秀", 1020), ("良好", 816), ("中等", 714), ("中等", 612), ("不及格", 408)]),
    ("方法技能", [("优秀", 990), ("良好", 792), ("中等", 693), ("及格", 594), ("不及格", 396)]),
    ("技术运用", [("优秀", 990), ("良好", 792), ("中等", 693), ("及格", 594), ("不及格", 396)]),
    ("专业素养", [("优秀", 2010), ("良好", 1608), ("中等", 1407), ("及格", 1206), ("不及格", 804)]),
    ("学习体验", [("优秀", 990), ("良好", 792), ("中等", 693), ("及格", 594), ("不及格", 396)]),
    ("考核反馈", [("优秀", 1000), ("良好", 800), ("中等", 700), ("及格", 600), ("及格", 400)]),
    ("反思创新", [("优秀", 1000), ("良好", 800), ("中等", 700), ("及格", 600), ("不及格", 400)]),
]


def fmt_score(score: int) -> str:
    return f"{score / 100:.2f}".rstrip("0").rstrip(".")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--integer-only",
        action="store_true",
        help="only output totals whose score is an integer",
    )
    args = parser.parse_args()

    totals: dict[int, dict[str, object]] = defaultdict(lambda: {"count": 0, "example": []})

    option_sets = [options for _, options in INDICATORS]
    for combo in product(*option_sets):
        total = sum(score for _, score in combo)
        totals[total]["count"] = int(totals[total]["count"]) + 1
        if not totals[total]["example"]:
            totals[total]["example"] = [grade for grade, _ in combo]

    displayed_totals = {
        total: data
        for total, data in totals.items()
        if not args.integer_only or total % 100 == 0
    }

    print("## 评价选项与总分组合参考")
    print()
    if args.integer_only:
        print("以下内容基于网页复制出的 `简明教育史` 学生评教指标整理。分数计算使用百分位整数枚举，当前表格仅保留总分为整数的组合。")
    else:
        print("以下内容基于网页复制出的 `简明教育史` 学生评教指标整理。分数计算使用百分位整数枚举，避免浮点误差。")
    print()
    print("### 选项分数表")
    print()
    print("| 序号 | 指标 | 选项分数 |")
    print("| --- | --- | --- |")
    for index, (name, options) in enumerate(INDICATORS, 1):
        option_text = " / ".join(f"{grade}({fmt_score(score)})" for grade, score in options)
        print(f"| {index} | {name} | {option_text} |")

    print()
    print("### 组合统计")
    print()
    print(f"- 指标数量: `{len(INDICATORS)}`")
    print("- 每个指标选项数: `5`")
    print(f"- 原始组合数: `{5 ** len(INDICATORS)}`")
    print(f"- 可达总分数量: `{len(totals)}`")
    if args.integer_only:
        print(f"- 整数总分数量: `{len(displayed_totals)}`")
    print(f"- 最低总分: `{fmt_score(min(totals))}`")
    print(f"- 最高总分: `{fmt_score(max(totals))}`")

    print()
    print("### 可达总分参考表")
    print()
    print("| 总分 | 组合数量 | 示例档位顺序 |")
    print("| --- | ---: | --- |")
    for total in sorted(displayed_totals, reverse=True):
        data = displayed_totals[total]
        example = " / ".join(data["example"])
        print(f"| {fmt_score(total)} | {data['count']} | {example} |")


if __name__ == "__main__":
    main()
