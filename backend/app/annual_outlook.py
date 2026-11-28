"""Next-year cafe sales range: last year's total scaled by past errors of the same rule."""
from statistics import quantiles

WINDOW = 8
HOLDOUT = 4
MIN_SAMPLES = 30
GROUPS = ((30, "카페 30곳 이상"), (10, "카페 10~29곳"), (3, "카페 3~9곳"))


def quarter_index(quarter: str) -> int:
    return int(quarter[:4]) * 4 + int(quarter[-1]) - 1


def quarter_label(index: int) -> str:
    return f"{index // 4}Q{index % 4 + 1}"


def group_of(stores: int | None) -> str | None:
    return next((label for low, label in GROUPS if stores is not None and stores >= low), None)


def _series(rows) -> dict[int, tuple[float, int]]:
    return {quarter_index(r.quarter): (r.total_sales_krw, r.store_count) for r in rows
            if r.total_sales_krw and r.total_sales_krw > 0 and r.store_count and r.store_count > 0}


def _year(series, end: int) -> tuple[float, float] | None:
    values = [series.get(i) for i in range(end - 3, end + 1)]
    if None in values:
        return None
    return sum(s for s, _ in values), sum(s / n for s, n in values)


def _outcomes(histories) -> list[tuple[int, str, float, float]]:
    """(origin, group, actual/predicted total, actual/predicted per store) for every past origin."""
    result = []
    for series in histories:
        for origin in series:
            group, last, actual = group_of(series[origin][1]), _year(series, origin), _year(series, origin + 4)
            if group and last and actual:
                result.append((origin, group, actual[0] / last[0], actual[1] / last[1]))
    return result


def _range(values: list[float]) -> tuple[float, float]:
    cuts = quantiles(values, n=10, method="inclusive")
    return cuts[0], cuts[-1]


def calibrate(histories, quarter: str) -> dict[str, dict]:
    """80% ranges per store-count group from the latest WINDOW origins whose next year is observed.

    Coverage is measured by setting the range on the WINDOW origins before the latest HOLDOUT
    origins and counting how many of those held-out outcomes fall inside it.
    """
    outcomes = _outcomes([_series(rows) for rows in histories])
    latest = quarter_index(quarter) - 4
    bands = {}
    for _, group in GROUPS:
        def window(first, last):
            return [o[2:] for o in outcomes if o[1] == group and first <= o[0] <= last]
        recent = window(latest - WINDOW + 1, latest)
        past = window(latest - HOLDOUT - WINDOW + 1, latest - HOLDOUT)
        held = window(latest - HOLDOUT + 1, latest)
        if min(len(recent), len(past), len(held)) < MIN_SAMPLES:
            continue

        def fit(kind):
            low, high = _range([v[kind] for v in past])
            return _range([v[kind] for v in recent]), sum(low <= v[kind] <= high for v in held) / len(held) * 100
        (sales, coverage), (average, average_coverage) = fit(0), fit(1)
        bands[group] = {"sales": sales, "average": average, "coverage_pct": coverage,
                        "average_coverage_pct": average_coverage, "sample_count": len(recent)}
    return bands


def outlook(rows, quarter: str, bands: dict[str, dict]) -> dict | None:
    series = _series(rows)
    end = quarter_index(quarter)
    last = _year(series, end)
    group = group_of(series[end][1]) if end in series else None
    if last is None or group not in bands:
        return None
    band = bands[group]
    return {
        "start_quarter": quarter_label(end + 1), "end_quarter": quarter_label(end + 4),
        "group": group, "sample_count": band["sample_count"],
        "last_year_sales_krw": last[0], "sales_low_krw": last[0] * band["sales"][0], "sales_high_krw": last[0] * band["sales"][1],
        "last_year_average_sales_krw": last[1],
        "average_low_krw": last[1] * band["average"][0], "average_high_krw": last[1] * band["average"][1],
        "coverage_pct": band["coverage_pct"], "average_coverage_pct": band["average_coverage_pct"],
    }
