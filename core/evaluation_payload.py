from core.evaluation_models import EvaluationDetail, EvaluationPayloadError


def score_text(score: float) -> str:
    return f"{score:.2f}".rstrip("0").rstrip(".")


def build_submit_payload(detail: EvaluationDetail, selections: dict[str, str]) -> dict:
    payload: dict = detail.static_params.copy()
    payload["issubmit"] = "1"
    payload["pj06xh"] = detail.indicator_order

    for indicator in detail.indicators:
        selected_option = selections.get(indicator.id)
        if not selected_option:
            raise EvaluationPayloadError(f"指标 {indicator.title} 尚未选择")

        option_ids = {option.option_id for option in indicator.options}
        if selected_option not in option_ids:
            raise EvaluationPayloadError(f"指标 {indicator.title} 的选项无效")

        payload[f"pj0601id_{indicator.id}"] = selected_option
        for option in indicator.options:
            payload[f"pj0601fz_{indicator.id}_{option.option_id}"] = score_text(option.score)

    return payload
