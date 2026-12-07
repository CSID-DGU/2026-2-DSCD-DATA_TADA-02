import math
from statistics import median

import pytest

from backend.app.analysis import competition_type, divide, yoy
from backend.app.supabase_data import quarter_start, quarter_weekday_counts, sales_by_day_type

CODES = ["3120052", "3120104", "3120100", "3120050", "3120053"]


def test_visit_sales_separates_amount_and_payment_shares():
    counts = quarter_weekday_counts(quarter_start("2026Q2"))
    shares = {"sale_share_00": 0.66, "sale_share_01": 0.34, "sale_share_23": 0.8, "sale_share_24": 0.2}
    result = sales_by_day_type(1_000_000, 100, shares, counts)
    assert result == {
        "weekday": {"days": 65, "sales_share_pct": 66, "average_payment_krw": 8_250},
        "weekend": {"days": 26, "sales_share_pct": 34, "average_payment_krw": 17_000},
    }
    incomplete = sales_by_day_type(1_000_000, 100, {**shares, "sale_share_01": None, "sale_share_23": 0}, counts)
    assert incomplete["weekday"]["sales_share_pct"] == 66
    assert incomplete["weekday"]["average_payment_krw"] is None
    assert incomplete["weekend"]["sales_share_pct"] is None
    assert sales_by_day_type(None, 100, shares, counts) is None


def test_health_catalog_and_timing(client):
    for path in ("/health/live", "/health/ready", "/api/v1/config", "/api/v1/areas"):
        response = client.get(path)
        assert response.status_code == 200
        assert response.headers["x-request-id"]
        assert response.headers["server-timing"].startswith("app;dur=")
    response = client.get("/api/v1/areas")
    assert response.json()["total"] == 1596
    assert len(response.json()["items"]) == 1596
    assert "경계가 아닙니다" in response.json()["marker_meaning"]
    values = client.get("/api/v1/areas", params={"q": "성수역", "district": "성동구"}).json()["items"]
    assert values and all("성수역" in a["name"] and a["district"] == "성동구" for a in values)
    config = client.get('/api/v1/config').json()
    assert config['max_candidates'] == 5
    assert len(config['demo_area_codes']) == 5


@pytest.mark.parametrize("endpoint", ['comparisons', 'explanations'])
@pytest.mark.parametrize("codes", [[], CODES + ["3130310"], [CODES[0], CODES[0]]])
def test_candidate_limit_and_duplicate_validation(client, codes, endpoint):
    payload = {"area_codes": codes}
    if endpoint == 'explanations':
        payload.update(scope='comparison', section='competition')
    response = client.post(f"/api/v1/{endpoint}", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]


def test_five_candidates_order_and_independent_arithmetic(client):
    response = client.post("/api/v1/comparisons", json={"area_codes": CODES[::-1]})
    assert response.status_code == 200
    body = response.json()
    assert [i["area"]["code"] for i in body["items"]] == CODES[::-1]
    assert body["meta"]["data_mode"] == "demo"
    for item in body["items"]:
        m = item["metrics"]
        assert math.isclose(m["average_sales_krw"], m["total_sales_krw"] / m["store_count"])
        assert math.isclose(m["average_payment_krw"], m["total_sales_krw"] / m["transaction_count"])
        assert math.isclose(m["transactions_per_store"], m["transaction_count"] / m["store_count"])


def test_missing_data_stays_null(client):
    response = client.get("/api/v1/areas/3130310/analysis")
    assert response.status_code == 200
    data = response.json()
    assert data["current"] is None and data["forecast"] is None
    assert data["missing_reason"] and data["observations"] == []
    assert client.get("/api/v1/areas/unknown/analysis").status_code == 404
    assert client.get("/api/v1/areas/3120052/analysis?quarter=2026Q9").status_code == 422
    assert client.post("/api/v1/comparisons", json={"area_codes": CODES, "industry_code": "CS100001"}).status_code == 422


def test_observations_yoy_and_unvalidated_forecast(client):
    body = client.get(f"/api/v1/areas/{CODES[0]}/analysis").json()
    rows = {r["quarter"]: r for r in body["observations"]}
    for quarter, row in rows.items():
        old = rows.get(str(int(quarter[:4]) - 1) + quarter[4:])
        if old:
            assert math.isclose(row["sales_yoy_pct"], (row["total_sales_krw"] / old["total_sales_krw"] - 1) * 100)
        else:
            assert row["sales_yoy_pct"] is None
    assert [p["quarter"] for p in body["forecast"]["points"]] == ["2026Q3", "2026Q4"]
    assert "개발용 가상 자료" in body["meta"]["warning"]
    assert body["forecast"]["coverage_validated"] is False
    for p in body["forecast"]["points"]:
        assert p["lower90_krw"] < p["lower80_krw"] < p["average_sales_krw"] < p["upper80_krw"] < p["upper90_krw"]
    assert body["boundary"] is None


def test_supabase_warning_without_forecast(client, monkeypatch):
    code = CODES[0]
    db = client.app.state.db
    snapshot = db.snapshot(code, "2026Q2")
    monkeypatch.setattr(type(db), "data_mode", property(lambda _: "supabase"))
    monkeypatch.setattr(db, "snapshot", lambda *_: {**snapshot, "forecast": None})

    response = client.get(f"/api/v1/areas/{code}/analysis")
    assert response.status_code == 200
    detail = response.json()
    assert detail["forecast"] is None
    assert "수집 시점의 공개 자료" in detail["meta"]["warning"]

    response = client.post("/api/v1/explanations", json={
        "area_codes": [code], "scope": "comparison", "section": "rent",
    })
    assert response.status_code == 200
    estimate = response.json()["evidence"]["facts"][f"{code}.rental_estimate"]
    assert "수집 시점의 공개 임대 광고" in estimate["method"]


def test_report_comparison_history_transaction_change_and_total_forecast(client):
    item = client.post('/api/v1/comparisons', json={"area_codes": CODES[:1]}).json()['items'][0]
    rows = {r['quarter']: r for r in item['observations']}
    assert math.isclose(item['metrics']['transactions_yoy_pct'],
                        (rows['2026Q2']['transaction_count'] / rows['2025Q2']['transaction_count'] - 1) * 100)
    body = client.get(f'/api/v1/areas/{CODES[0]}/analysis').json()
    for point in body['forecast']['points']:
        prior = rows['2025' + point['quarter'][4:]]
        assert math.isclose(point['total_sales_krw'], prior['total_sales_krw'] * (1 + point['sales_yoy_pct'] / 100))
    overview = client.post('/api/v1/explanations', json={"scope": "comparison", "section": "competition", "area_codes": CODES[:1]}).json()
    assert f'{CODES[0]}.transactions_yoy_pct' in overview['evidence']['facts']
    assert f'{CODES[0]}.observations' in overview['evidence']['facts']


def test_market_overview_matches_comparison_and_derives_screening_fields(client, monkeypatch):
    response = client.get('/api/v1/market/overview')
    assert response.status_code == 200
    body = response.json()
    assert sorted(i['area_code'] for i in body['items']) == sorted(CODES)
    compared = {i['area']['code']: i for i in client.post('/api/v1/comparisons', json={"area_codes": CODES}).json()['items']}
    for item in body['items']:
        assert item['average_sales_krw'] == compared[item['area_code']]['metrics']['average_sales_krw']
        assert item['closed_store_count'] is None and item['worker_count'] is None
        assert len(item['transaction_shares']['age']) == 6 and len(item['transaction_shares']['weekday']) == 7
        assert 'annual_outlook' in item
    item = next(i for i in body['items'] if i['area_code'] == CODES[0])
    rentals = [r for r in compared[CODES[0]]['rentals'] if r['area_m2'] and r['monthly_rent_krw'] is not None]
    assert item['rent_sample_count'] == len(rentals)
    assert math.isclose(item['rent_per_m2_krw'], median(r['monthly_rent_krw'] / r['area_m2'] for r in rentals))
    detail = client.get(f'/api/v1/areas/{CODES[0]}/analysis').json()
    rows = {r['quarter']: r for r in detail['observations']}
    rates = [(p['average_sales_krw'] / rows['2025' + p['quarter'][4:]]['average_sales_krw'] - 1) * 100 for p in detail['forecast']['points']]
    assert math.isclose(item['forecast_average_sales_change_pct'], sum(rates) / len(rates))

    db = client.app.state.db
    snapshots = db.snapshots(CODES, "2026Q2")
    extras = {"opened_store_count": 3, "closed_store_count": 2, "franchise_store_count": 10, "worker_count": 5000, "resident_count": 900}
    monkeypatch.setattr(db, "snapshots", lambda *_: {code: {**s, "extras": extras} for code, s in snapshots.items()})
    assert client.get('/api/v1/market/overview').json()['items'][0]['closed_store_count'] is None
    client.app.state.analysis._market.clear()
    item = client.get('/api/v1/market/overview').json()['items'][0]
    assert {key: item[key] for key in extras} == extras


def test_report_rent_evidence_uses_selected_area_and_floor(client):
    request = {"scope": "comparison", "section": "rent", "area_codes": CODES[:1],
               "rental_area_m2": 50, "rental_floor": "1층"}
    response = client.post('/api/v1/explanations', json=request)
    assert response.status_code == 200
    first = response.json()
    estimate = first['evidence']['facts'][f'{CODES[0]}.rental_estimate']
    assert "개발용 가상 매물" in estimate["method"]
    assert estimate['sample_count'] == 2
    assert math.isclose(estimate['monthly_rent_krw'], (3900000 + 2200000) / (66.1 + 29.8) * 50)
    assert math.isclose(estimate['sales_ratio_pct'], estimate['monthly_rent_krw'] / (78000000 / 3) * 100)
    request['rental_area_m2'] = 100
    second = client.post('/api/v1/explanations', json=request).json()
    assert first['cache_key'] != second['cache_key']
    request['rental_floor'] = '3층'
    missing = client.post('/api/v1/explanations', json=request).json()['evidence']['facts'][f'{CODES[0]}.rental_estimate']
    assert missing['monthly_rent_krw'] is None and missing['sales_ratio_pct'] is None
    request['rental_area_m2'] = 0
    assert client.post('/api/v1/explanations', json=request).status_code == 422


def test_nearby_radius_filters_and_listing_ownership(client):
    code = CODES[0]
    listing = client.get(f"/api/v1/areas/{code}/analysis").json()["rentals"][0]["id"]
    counts = []
    for radius in (100, 300, 500):
        r = client.get(f"/api/v1/areas/{code}/nearby-stores", params={"listing_id": listing, "radius_m": radius})
        assert r.status_code == 200
        values = r.json()
        assert all(s["distance_m"] <= radius for s in values)
        assert [s["distance_m"] for s in values] == sorted(s["distance_m"] for s in values)
        counts.append(len(values))
    assert counts == sorted(counts) and counts[0] < counts[-1]
    assert client.get(f"/api/v1/areas/{CODES[1]}/nearby-stores", params={"listing_id": listing}).status_code == 404
    assert client.get(f"/api/v1/areas/{code}/nearby-stores", params={"listing_id": listing, "radius_m": 99999}).status_code == 422


def test_visit_stores_combines_rental_and_route_and_validates_path(client):
    from backend.app.visit_geometry import METERS_PER_LATITUDE, VisitFootprint

    code = CODES[0]
    listing = client.get(f"/api/v1/areas/{code}/analysis").json()["rentals"][0]
    lat, lon = listing["latitude"], listing["longitude"]
    near = client.get(f"/api/v1/areas/{code}/nearby-stores", params={"listing_id": listing["id"], "radius_m": 100})
    path = [(lat + 250 / METERS_PER_LATITUDE, lon), (lat, lon)]
    payload = {"listing_id": listing["id"], "path": path}
    url = f"/api/v1/areas/{code}/visit-stores"
    response = client.post(url, json=payload)
    assert response.status_code == 200
    values = response.json()
    assert {row["id"] for row in near.json()} <= {row["id"] for row in values}
    assert all(s["distance_m"] <= 100 or s["route_distance_m"] <= 50 for s in values)
    assert client.post(f"/api/v1/areas/{CODES[1]}/visit-stores", json=payload).status_code == 404
    assert client.post(url, json={**payload, "path": path[::-1]}).status_code == 422
    assert client.post(url, json={**payload, "path": [path[0]]}).status_code == 422

    footprint = VisitFootprint(lat, lon, path)
    assert footprint.distances(lat + 210 / METERS_PER_LATITUDE, lon + 25 / footprint.meters_per_longitude) == pytest.approx(
        (211.48, 25), abs=0.01,
    )
    assert footprint.distances(lat + 325 / METERS_PER_LATITUDE, lon) == pytest.approx((325, 75))


def test_metrics_use_route_templates_not_user_values(client):
    for code in CODES:
        client.get(f"/api/v1/areas/{code}/analysis")
    client.get('/unknown-user-path')
    metrics = client.get("/metrics").text
    assert 'route="/api/v1/areas/{area_code}/analysis"' in metrics
    assert 'le="+Inf"' in metrics
    assert CODES[0] not in metrics and 'unknown-user-path' not in metrics


def test_llm_disabled_all_page_contexts_and_missing(client):
    for scope, sections, codes in [("comparison", ["profitability", "competition", "demand", "rent"], CODES),
                                   ("detail", ["profitability", "competition", "demand", "location"], CODES[:1])]:
        for section in sections:
            result = client.post("/api/v1/explanations", json={"scope": scope, "section": section, "area_codes": codes})
            assert result.status_code == 200
            assert result.json()["status"] == "disabled"
            assert result.json()["content"] is None
            assert all(f"{code}.name" in result.json()["evidence"]["facts"] for code in codes)
    assert client.post("/api/v1/explanations", json={"scope": "detail", "section": "competition", "area_codes": CODES}).status_code == 422
    result = client.post("/api/v1/explanations", json={"scope": "comparison", "section": "competition", "area_codes": ["3130310"]})
    assert result.json()["status"] == "unavailable"
    result = client.post("/api/v1/explanations", json={"scope": "detail", "section": "location", "location_view": "stores", "area_codes": CODES[:1]})
    assert result.status_code == 422


def test_zero_denominators_and_boundary_classification():
    assert divide(100, 0) is None and yoy(10, 0) is None and yoy(None, 10) is None
    assert yoy(0, 10) == -100
    assert competition_type(0, 2) == "변화 없음 / 경계"
    assert competition_type(1, 2) == "시장확장형"
    assert competition_type(1, -2) == "매출개선형"
    assert competition_type(-1, 2) == "경쟁압박형"
    assert competition_type(-1, -2) == "시장축소형"


def test_internal_error_and_readiness_failure_are_observable(client, monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("private internal detail")
    monkeypatch.setattr(client.app.state.analysis, "detail", broken)
    response = client.get("/api/v1/areas/3120052/analysis")
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "private internal detail" not in response.text
    assert response.headers["x-request-id"]
    assert client.get("/health/live").status_code == 200
    monkeypatch.setattr(client.app.state.db.engine, "connect", broken)
    assert client.get("/health/ready").status_code == 503
