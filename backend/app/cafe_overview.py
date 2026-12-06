from datetime import date
from math import ceil
from pathlib import Path
from statistics import mean, median

from .analysis import AnalysisService, divide, yoy
from .annual_outlook import quarter_index, quarter_label
from .schemas import CafeOverviewContent, CafeOverviewRequest, CurrentMetrics, Distribution, Observation, Rental

PROMPTS = Path(__file__).with_name("prompts") / "cafe"
METRICS = ("sales", "demand", "competition")


def load_cafe_overview_prompt(scope: str) -> str:
    return "\n\n".join((PROMPTS / f"{name}.md").read_text(encoding="utf-8").strip()
                       for name in ("common", scope))


def metrics(row: CurrentMetrics | Observation | None, quarter: str) -> dict:
    index = quarter_index(quarter)
    year, season = divmod(index, 4)
    next_year, next_season = divmod(index + 1, 4)
    days = (date(next_year, next_season * 3 + 1, 1) - date(year, season * 3 + 1, 1)).days
    return {
        "sales": divide(row.average_sales_krw, 30_000) if row else None,
        "demand": divide(row.transaction_count, row.store_count * days) if row else None,
        "competition": row.store_count if row else None,
    }


def city_position(key: str, value: float | None, values: list) -> int | None:
    if value is None or not values:
        return None
    ahead = sum(other < value if key == "competition" else other > value for other in values)
    return ceil((ahead + 1) / len(values) * 100)


def rent_facts(rentals: list[Rental], monthly_sales: float | None, *, first_floor: bool) -> dict:
    ads = {r.source_url or r.id: r for r in rentals if not first_floor or r.floor == "1층"}
    rates = [r.monthly_rent_krw / r.area_m2 for r in ads.values()
             if r.area_m2 and r.area_m2 > 0 and r.monthly_rent_krw is not None
             and 0 < r.monthly_rent_krw < 100_000_000]
    deposits = [r.deposit_krw for r in ads.values() if r.deposit_krw is not None and r.deposit_krw >= 0]
    facts = {"listing_count": len(ads), "usable_rent_count": len(rates)}
    if first_floor:
        ten_pyeong = mean(rates) * 33.05785 if rates else None
        facts["average_10_pyeong_monthly_rent_krw"] = ten_pyeong
        facts["average_deposit_krw"] = mean(deposits) if deposits else None
    else:
        ten_pyeong = median(rates) * 33.05785 if len(rates) >= 3 else None
        facts["median_10_pyeong_monthly_rent_krw"] = ten_pyeong
    facts["pct_of_monthly_sales_per_cafe"] = divide(ten_pyeong, monthly_sales * 100 if monthly_sales else None)
    return facts


def distribution_peaks(distribution: Distribution) -> dict:
    peaks = {}
    for group in ("time", "weekday", "age"):
        bins = [b for b in getattr(distribution, group) if b.value is not None and b.value > 0]
        highest = max((b.value for b in bins), default=None)
        peaks[group] = [{"label": b.label, "share_pct": b.share_pct} for b in bins if b.value == highest]
    return peaks


def build_cafe_overview_evidence(analysis: AnalysisService, req: CafeOverviewRequest) -> dict:
    comparison = req.scope == "comparison"
    areas = sorted(req.area_codes)
    items = analysis.area_details(areas, req.quarter) if comparison else [analysis.detail(areas[0], req.quarter)]
    market = analysis.market_overview(req.quarter)
    by_code = {row.area_code: row for row in market.items}
    city = {key: [] for key in METRICS}
    for row in market.items:
        for key, value in metrics(row, req.quarter).items():
            if value is not None:
                city[key].append(value)

    anchor = quarter_index(req.quarter)
    recent = {quarter_label(anchor - offset) for offset in range(4)}
    targets = set()
    facts = []
    for item in items:
        extras = by_code.get(item.area.code)
        current = item.current
        now = metrics(extras or current, req.quarter)
        rents = rent_facts(item.rentals, now["sales"], first_floor=True)
        history = [row for row in item.observations if row.quarter <= req.quarter]
        prior = next((row for row in history if row.quarter == quarter_label(anchor - 4)), None)
        prior_metrics = metrics(prior, quarter_label(anchor - 4))
        past_sales = {row.quarter: row.average_sales_krw for row in history}
        forecast = [
            {"quarter": point.quarter, "per_cafe_yoy_pct": yoy(
                point.average_sales_krw, past_sales.get(quarter_label(quarter_index(point.quarter) - 4)))}
            for point in (item.forecast.points if item.forecast else [])
            if 1 <= quarter_index(point.quarter) - anchor <= 2
        ]
        evidence = {
            "area_code": item.area.code, "area_name": item.area.name, "district": item.area.district,
            "current": now,
            "city_top_percent": {key: city_position(key, value, city[key]) for key, value in now.items()},
            "recent_four_quarters": [
                {"quarter": row.quarter, **metrics(row, row.quarter)}
                for row in history if row.quarter in recent
            ],
            "first_floor_rent": rents,
            "current_yoy_pct": {key: yoy(now[key], prior_metrics[key]) for key in METRICS},
            "forecast_sales": forecast,
            "forecast_per_cafe_mean_yoy_pct": extras.forecast_average_sales_change_pct if extras else None,
            "peaks": {key: distribution_peaks(value) for key, value in item.demand.items()},
            "franchise_share_pct": divide(100 * extras.franchise_store_count, now["competition"])
                if extras and extras.franchise_store_count is not None else None,
            "opened_store_count": extras.opened_store_count if extras else None,
            "closed_store_count": extras.closed_store_count if extras else None,
        }
        targets.update(key for key, value in now.items() if value is not None)
        if rents["listing_count"]:
            targets.add("rent")

        if not comparison:
            sales_history = [row for row in history
                             if row.total_sales_krw is not None or row.average_sales_krw is not None]
            recent_sales = [row for row in sales_history if quarter_index(row.quarter) >= anchor - 11]
            if recent_sales and max(quarter_index(row.quarter) for row in recent_sales) >= anchor - 7:
                sales_history = recent_sales
            evidence.update({
                "all_floor_rent": rent_facts(item.rentals, now["sales"], first_floor=False),
                "current_statistics": current.model_dump(mode="json") if current else None,
                "transactions_per_store_yoy_pct": yoy(
                    current.transactions_per_store if current else None,
                    divide(prior.transaction_count, prior.store_count) if prior else None,
                ),
                "observed_sales": [
                    {"quarter": row.quarter, "total_sales_krw": row.total_sales_krw,
                     "monthly_sales_per_cafe_10k_krw": divide(row.average_sales_krw, 30_000)}
                    for row in sales_history
                ],
                "customer_distributions": {key: value.model_dump(mode="json") for key, value in item.demand.items()},
                "observed_store_counts": [
                    {"quarter": row.quarter, "store_count": row.store_count, "total_sales_krw": row.total_sales_krw}
                    for row in history
                ],
                "franchise_store_count": extras.franchise_store_count if extras else None,
                "mapped_cafe_count": len(item.stores),
            })
            if sales_history:
                targets.add("sales")
            if history:
                targets.add("competition")
            if item.demand:
                targets.add("demand")
            if item.stores or item.rentals:
                targets.add("rent")
        facts.append(evidence)

    return {
        "page": {"scope": req.scope, "section": req.section},
        "quarter": req.quarter, "industry_code": req.industry_code, "data_mode": analysis.db.data_mode,
        "data_versions": {"analysis": [item.meta.data_version for item in items], "market": market.meta.data_version},
        "concerns": req.concerns, "link_targets": sorted(targets), "areas": facts,
    }


def validate_cafe_overview(content: CafeOverviewContent, evidence: dict):
    if [answer.concern for answer in content.concern_answers] != evidence["concerns"]:
        raise ValueError("Expected an answer for every concern, in priority order")
    if any(not 1 <= len(answer.text.strip()) <= 800 for answer in content.concern_answers):
        raise ValueError("Empty or oversized concern answer")
    if not 1 <= len(content.paragraphs) <= 3 or any(not p.strip() for p in content.paragraphs):
        raise ValueError("Expected one to three nonempty paragraphs")
    if len("".join(content.paragraphs)) > 850:
        raise ValueError("Overview too long")
    if content.rent_assessment is not None and not 1 <= len(content.rent_assessment.strip()) <= 500:
        raise ValueError("Empty or oversized rent assessment")
    targets = {link.target for link in content.links}
    if not 1 <= len(content.links) <= 2 or len(targets) != len(content.links):
        raise ValueError("Expected one or two distinct chart links")
    if not targets <= set(evidence["link_targets"]) or any(
        not 1 <= len(link.label.strip()) <= 45 for link in content.links
    ):
        raise ValueError("Invalid chart link")
    if "\u00b7" in content.model_dump_json():
        raise ValueError("Forbidden punctuation")
