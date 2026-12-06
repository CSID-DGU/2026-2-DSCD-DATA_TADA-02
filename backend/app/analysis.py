import math
from statistics import median

from fastapi import HTTPException

from .annual_outlook import calibrate, outlook
from .db import Database
from .schemas import (
    Area, ComparisonItem, ComparisonResponse, CurrentMetrics, DetailResponse,
    MarketArea, MarketOverviewResponse, Metadata, Observation, QueryContext, Store, VisitStore, VisitStoresRequest,
)
from .visit_geometry import RENTAL_RADIUS_M, ROUTE_RADIUS_M, InvalidVisitPath, VisitFootprint


def divide(value: float | None, denominator: float | None) -> float | None:
    return value / denominator if value is not None and denominator is not None and denominator > 0 else None


def yoy(value: float | None, old: float | None) -> float | None:
    return (value / old - 1) * 100 if value is not None and old is not None and old > 0 else None


def competition_type(sales: float | None, stores: float | None) -> str:
    if sales is None or stores is None:
        return "자료 부족"
    if sales == 0 or stores == 0:
        return "변화 없음 / 경계"
    return {
        (True, True): "시장확장형", (True, False): "매출개선형",
        (False, False): "시장축소형", (False, True): "경쟁압박형",
    }[sales > 0, stores > 0]


def distance_m(lat1, lon1, lat2, lon2):
    a1, a2 = math.radians(lat1), math.radians(lat2)
    dlat, dlon = a2 - a1, math.radians(lon2 - lon1)
    hav = math.sin(dlat / 2) ** 2 + math.cos(a1) * math.cos(a2) * math.sin(dlon / 2) ** 2
    return 6371000 * 2 * math.asin(min(1, math.sqrt(hav)))


class AnalysisService:
    def __init__(self, db: Database):
        self.db = db
        self.catalog = {a["code"]: a for a in db.areas()}
        self._market: dict[str, MarketOverviewResponse] = {}

    def area(self, code: str) -> Area:
        if code not in self.catalog:
            raise HTTPException(404, "상권 코드를 찾을 수 없습니다.")
        return Area.model_validate(self.catalog[code])

    def observations(self, snapshot: dict) -> list[Observation]:
        rows = snapshot["observations"]
        by_quarter = {r["quarter"]: r for r in rows}
        result = []
        for row in rows:
            previous = by_quarter.get(f"{int(row['quarter'][:4]) - 1}{row['quarter'][4:]}")
            result.append(Observation(
                **row, average_sales_krw=divide(row["total_sales_krw"], row["store_count"]),
                sales_yoy_pct=yoy(row["total_sales_krw"], previous["total_sales_krw"] if previous else None),
                stores_yoy_pct=yoy(row["store_count"], previous["store_count"] if previous else None),
            ))
        return result

    def current(self, rows: list[Observation], quarter: str) -> CurrentMetrics | None:
        row = next((r for r in rows if r.quarter == quarter), None)
        if row is None:
            return None
        prior_quarter = f"{int(quarter[:4]) - 1}{quarter[4:]}"
        previous = next((r for r in rows if r.quarter == prior_quarter), None)
        return CurrentMetrics(
            **{k: getattr(row, k) for k in ["total_sales_krw", "store_count", "transaction_count", "average_sales_krw", "sales_yoy_pct", "stores_yoy_pct"]},
            transactions_per_store=divide(row.transaction_count, row.store_count),
            average_payment_krw=divide(row.total_sales_krw, row.transaction_count),
            average_sales_yoy_pct=yoy(row.average_sales_krw, previous.average_sales_krw if previous else None),
            transactions_yoy_pct=yoy(row.transaction_count, previous.transaction_count if previous else None),
            competition_type=competition_type(row.sales_yoy_pct, row.stores_yoy_pct),
        )

    def detail(self, code: str, quarter: str) -> DetailResponse:
        area = self.area(code)
        return self._detail(area, quarter, self.db.snapshot(code, quarter))

    def _detail(self, area: Area, quarter: str, snapshot: dict | None) -> DetailResponse:
        if snapshot is None:
            return DetailResponse(
                meta=Metadata(data_version="demo-v1", quarter=quarter), area=area, current=None,
                observations=[], forecast=None, demand={}, rentals=[], stores=[],
                missing_reason="이 상권과 분기의 분석 자료는 아직 연결되지 않았습니다.",
            )
        observations = self.observations(snapshot)
        current = self.current(observations, quarter)
        meta = Metadata(data_version=snapshot["data_version"], quarter=quarter, data_mode=self.db.data_mode)
        if self.db.data_mode == "supabase":
            meta.warning = "매출, 거래, 점포와 유동인구는 서울시 상권 통계입니다. 예측은 Ridge 기준 모델 결과입니다. 임대 광고와 카페 메뉴는 수집 시점의 공개 자료입니다."
        forecast = snapshot["forecast"]
        if forecast:
            # Older fixtures contain the equivalent total as a year-on-year rate.
            points = []
            for point in forecast["points"]:
                point = dict(point)
                prior = next((r for r in observations if r.quarter == f"{int(point['quarter'][:4]) - 1}{point['quarter'][4:]}"), None)
                if "total_sales_krw" not in point:
                    point["total_sales_krw"] = (prior.total_sales_krw * (1 + point["sales_yoy_pct"] / 100)
                        if prior and prior.total_sales_krw is not None and point.get("sales_yoy_pct") is not None else None)
                points.append(point)
            forecast = {**forecast, "points": points}
        return DetailResponse(
            meta=meta, area=area, current=current, observations=observations,
            forecast=forecast, demand=snapshot["demand"],
            rentals=snapshot["rentals"], stores=snapshot["stores"], boundary=None,
            missing_reason=None if current is not None else "선택한 분기의 카페 통계가 없습니다.",
        )

    def area_details(self, codes: list[str], quarter: str) -> list[DetailResponse]:
        areas = [self.area(code) for code in codes]
        snapshots = self.db.snapshots(codes, quarter)
        return [self._detail(area, quarter, snapshots.get(area.code)) for area in areas]

    def compare(self, query: QueryContext) -> ComparisonResponse:
        details = self.area_details(query.area_codes, query.quarter)
        return ComparisonResponse(meta=details[0].meta, items=[
            ComparisonItem(area=d.area, metrics=d.current, rentals=d.rentals, missing_reason=d.missing_reason, observations=d.observations)
            for d in details
        ])

    def market_overview(self, quarter: str) -> MarketOverviewResponse:
        # Published statistics are a fixed snapshot per quarter, so one computation serves every visitor.
        if quarter not in self._market:
            snapshots = self.db.snapshots(list(self.catalog), quarter)
            details = [(self._detail(self.area(code), quarter, snapshot), snapshot.get("extras", {}))
                       for code, snapshot in snapshots.items() if code in self.catalog]
            bands = calibrate([d.observations for d, _ in details], quarter)
            details = [(d, extras) for d, extras in details if d.current is not None]
            meta = details[0][0].meta if details else Metadata(data_version="demo-v1", quarter=quarter, data_mode=self.db.data_mode)
            self._market[quarter] = MarketOverviewResponse(meta=meta, items=[
                self._market_area(d, extras, outlook(d.observations, quarter, bands))
                for d, extras in sorted(details, key=lambda pair: pair[0].area.code)
            ])
        return self._market[quarter]

    def _market_area(self, detail: DetailResponse, extras: dict, annual: dict | None) -> MarketArea:
        by_quarter = {r.quarter: r for r in detail.observations}
        rates = []
        for point in detail.forecast.points if detail.forecast else []:
            prior = by_quarter.get(f"{int(point.quarter[:4]) - 1}{point.quarter[4:]}")
            rate = yoy(point.average_sales_krw, prior.average_sales_krw if prior else None)
            if rate is not None:
                rates.append(rate)
        distribution = detail.demand.get("transactions")
        samples = [r for r in detail.rentals if r.area_m2 and r.area_m2 > 0 and r.monthly_rent_krw is not None]
        return MarketArea(
            **detail.current.model_dump(), **extras, area_code=detail.area.code,
            transaction_shares={key: [b.share_pct for b in getattr(distribution, key)] for key in ("age", "time", "weekday")}
            if distribution else None,
            forecast_average_sales_change_pct=sum(rates) / len(rates) if rates else None,
            rent_sample_count=len(samples),
            # A few collected listings store rent in the wrong unit (hundreds of billions of won); the median ignores them.
            rent_per_m2_krw=median(r.monthly_rent_krw / r.area_m2 for r in samples) if samples else None,
            annual_outlook=annual,
        )

    def nearby(self, code: str, quarter: str, listing_id: str, radius_m: int):
        if self.db.remote:
            self.area(code)
            result = self.db.remote.nearby_candidates(code, listing_id, radius_m)
            if result is None:
                raise HTTPException(404, "이 상권의 기준 매물을 찾을 수 없습니다.")
            latitude, longitude, candidates = result
            stores = [Store.model_validate(item) for item in candidates]
        else:
            detail = self.detail(code, quarter)
            listing = next((r for r in detail.rentals if r.id == listing_id), None)
            if listing is None:
                raise HTTPException(404, "이 상권의 기준 매물을 찾을 수 없습니다.")
            latitude, longitude, stores = listing.latitude, listing.longitude, detail.stores
        results = []
        for store in stores:
            distance = distance_m(latitude, longitude, store.latitude, store.longitude)
            if distance <= radius_m:
                results.append(store.model_copy(update={"distance_m": round(distance, 1)}))
        return sorted(results, key=lambda s: (s.distance_m, s.id))

    def brand_menu(self, store_id: str):
        return self.db.remote.brand_menu(store_id) if self.db.remote else []

    def visit_stores(self, code: str, quarter: str, query: VisitStoresRequest):
        self.area(code)
        try:
            if self.db.remote:
                result = self.db.remote.visit_candidates(code, query.listing_id, query.path)
                if result is None:
                    raise HTTPException(404, "이 상권의 기준 매물을 찾을 수 없습니다.")
                footprint, raw_stores = result
                stores = [Store.model_validate(item) for item in raw_stores]
            else:
                detail = self.detail(code, quarter)
                listing = next((r for r in detail.rentals if r.id == query.listing_id), None)
                if listing is None:
                    raise HTTPException(404, "이 상권의 기준 매물을 찾을 수 없습니다.")
                footprint, stores = VisitFootprint(listing.latitude, listing.longitude, query.path), detail.stores
        except InvalidVisitPath as error:
            raise HTTPException(422, "선택한 매물과 연결되는 도보 경로를 다시 불러와 주세요.") from error
        results = []
        for store in stores:
            from_rental, from_route = footprint.distances(store.latitude, store.longitude)
            if from_rental <= RENTAL_RADIUS_M or from_route <= ROUTE_RADIUS_M:
                data = store.model_dump(exclude={"distance_m"})
                results.append(VisitStore(**data, distance_m=round(from_rental, 1), route_distance_m=round(from_route, 1)))
        return sorted(results, key=lambda store: (store.route_distance_m, store.distance_m, store.id))
