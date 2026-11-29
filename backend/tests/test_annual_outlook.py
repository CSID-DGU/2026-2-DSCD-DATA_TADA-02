import math
from types import SimpleNamespace

from backend.app.annual_outlook import MIN_SAMPLES, calibrate, outlook, quarter_index, quarter_label

QUARTERS = [quarter_label(quarter_index("2021Q1") + i) for i in range(22)]


def history(growth, stores=12, skip=()):
    return [SimpleNamespace(quarter=q, total_sales_krw=1e8 * growth ** i, store_count=stores)
            for i, q in enumerate(QUARTERS) if q not in skip]


def test_range_uses_past_year_on_year_errors_and_reports_coverage():
    growths = [1 + (i - 20) / 400 for i in range(41)]
    histories = [history(g) for g in growths]
    bands = calibrate(histories, "2026Q2")
    assert list(bands) == ["카페 10~29곳"]
    band = bands["카페 10~29곳"]
    ratios = sorted(g ** 4 for g in growths)
    assert ratios[3] < band["sales"][0] < ratios[5] and ratios[35] < band["sales"][1] < ratios[37]
    assert math.isclose(band["average"][0], band["sales"][0]) and band["sample_count"] == 41 * 8
    assert 78 <= band["coverage_pct"] <= 85

    result = outlook(histories[20], "2026Q2", bands)
    assert result["start_quarter"] == "2026Q3" and result["end_quarter"] == "2027Q2"
    assert math.isclose(result["last_year_sales_krw"], 4e8)
    assert result["sales_low_krw"] < 4e8 < result["sales_high_krw"]
    assert math.isclose(result["last_year_average_sales_krw"], 4e8 / 12)


def test_missing_last_year_or_small_group_has_no_range():
    histories = [history(1 + i / 400) for i in range(MIN_SAMPLES)]
    bands = calibrate(histories, "2026Q2")
    assert outlook(history(1, skip={"2025Q4"}), "2026Q2", bands) is None
    assert outlook(history(1, stores=40), "2026Q2", bands) is None
    assert outlook(history(1, stores=2), "2026Q2", bands) is None
