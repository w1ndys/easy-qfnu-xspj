from core.evaluation_models import EvaluationDetail, EvaluationIndicator


def calculate_total(indicators: list[EvaluationIndicator], selections: dict[str, str]) -> float:
    total = 0.0
    for indicator in indicators:
        selected = selections.get(indicator.id)
        for option in indicator.options:
            if option.option_id == selected:
                total += option.score
                break
    return round(total, 2)


def default_selections(detail: EvaluationDetail) -> dict[str, str]:
    return {
        indicator.id: indicator.options[0].option_id
        for indicator in detail.indicators
        if indicator.options
    }


def saved_selections(detail: EvaluationDetail) -> dict[str, str]:
    selections: dict[str, str] = {}
    for indicator in detail.indicators:
        selected = next(
            (option for option in indicator.options if option.selected),
            None,
        )
        if selected is not None:
            selections[indicator.id] = selected.option_id
    return selections


def build_preset(detail: EvaluationDetail, target_score: int) -> tuple[dict[str, str], float]:
    totals: dict[int, dict[str, str]] = {0: {}}
    for indicator in detail.indicators:
        next_totals: dict[int, dict[str, str]] = {}
        for total, selections in totals.items():
            for option in indicator.options:
                score = int(round(option.score * 100))
                new_total = total + score
                if new_total not in next_totals:
                    new_selections = selections.copy()
                    new_selections[indicator.id] = option.option_id
                    next_totals[new_total] = new_selections
        totals = next_totals

    target = target_score * 100
    candidates = [score for score in totals if score <= target and score % 100 == 0]
    if not candidates:
        candidates = [score for score in totals if score % 100 == 0]
    if not candidates:
        candidates = list(totals)
    best_total = min(candidates, key=lambda score: (abs(target - score), -score))
    return totals[best_total], best_total / 100
