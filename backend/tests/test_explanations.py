import asyncio

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from backend.app.config import Settings
from backend.app.db import PERMANENT_EXPIRY, ExplanationRow
from backend.app.explanations import ExplanationService
from backend.app.main import create_app
from backend.app.schemas import CafeOverviewContent, ExplanationBlock, ExplanationContent, ExplanationRequest


def content(evidence):
    overview = evidence["section"] == "competition"
    ids = evidence["area_data"][0]["evidence_ids"]
    return ExplanationContent(
        summary="개발용 가상 자료 해설",
        blocks=[ExplanationBlock(title="수치 관계", text="제공된 가상 수치를 설명합니다.", evidence_ids=ids[:1])] if overview else [],
        caveats=[],
        area_summaries=[{"area_code": area["area_code"], "text": "가상 상권의 상황을 설명합니다."}
                        for area in evidence["area_data"]] if overview else [],
    )


def test_cache_model_context_and_failure_isolation(tmp_path):
    calls = []

    async def provider(evidence):
        calls.append(evidence)
        return content(evidence), {"input_tokens": 10, "output_tokens": 20}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'llm.db'}", llm_enabled=True,
                        openai_api_key="test-not-a-secret", openai_model="test-model-a", _env_file=None)
    query = {"scope": "comparison", "section": "competition", "area_codes": ["3120052", "3120104"]}
    with TestClient(create_app(settings, provider)) as client:
        first = client.post("/api/v1/explanations", json=query).json()
        with client.app.state.db.comparison_session.begin() as session:
            stored = session.get(ExplanationRow, first["cache_key"])
            assert stored.expires_at == PERMANENT_EXPIRY
            stored.expires_at = 1  # Simulate a completed row from the former TTL policy.
        second = client.post("/api/v1/explanations", json={**query, "area_codes": query["area_codes"][::-1]}).json()
        assert first["status"] == "completed" and not first["cache_hit"]
        assert second["cache_hit"] and first["cache_key"] == second["cache_key"]
        assert first["content"] == second["content"]
        assert len(calls) == 1
        changed = client.post("/api/v1/explanations", json={**query, "section": "profitability"}).json()
        assert changed["cache_key"] != first["cache_key"] and len(calls) == 2
        client.app.state.explanations.settings.openai_model = "test-model-b"
        newer = client.post("/api/v1/explanations", json=query).json()
        assert newer["cache_key"] != first["cache_key"] and len(calls) == 3


def test_provider_failure_invalid_evidence_and_timeout_leave_analysis_available(tmp_path):
    async def failing(_):
        raise RuntimeError("Do not echo provider details")

    async def invalid(evidence):
        value = content(evidence)
        value.blocks[0].evidence_ids = ["invented"]
        return value, {}

    async def slow(evidence):
        await asyncio.sleep(2)
        return content(evidence), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'failure.db'}", llm_enabled=True,
                        openai_api_key="test", openai_model="test", llm_timeout_seconds=1, _env_file=None)
    with TestClient(create_app(settings, failing)) as client:
        query = {"scope": "comparison", "section": "competition", "area_codes": ["3120052"]}
        for provider in (failing, invalid, slow):
            client.app.state.explanations.provider = provider
            response = client.post("/api/v1/explanations", json=query)
            assert response.status_code == 502 and response.json()["status"] == "failed"
            assert "provider details" not in response.text and "invented" not in response.text
            assert client.get("/api/v1/areas/3120052/analysis").status_code == 200


def test_database_claim_deduplicates_separate_service_instances(tmp_path):
    calls = []

    async def provider(evidence):
        calls.append(1)
        await asyncio.sleep(.05)
        return content(evidence), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'race.db'}", llm_enabled=True,
                        openai_api_key="test", openai_model="test", _env_file=None)
    with TestClient(create_app(settings, provider)) as client:
        original = client.app.state.explanations
        other = ExplanationService(settings, original.db, original.analysis, provider)
        query = ExplanationRequest(scope="comparison", section="competition", area_codes=["3120052"])

        async def race():
            return await asyncio.gather(original.explain(query), other.explain(query))

        results = asyncio.run(race())
        assert {r.status for r in results} == {"completed", "running"}
        assert len(calls) == 1


def test_access_token_is_enforced(tmp_path):
    settings = Settings(database_url=f"sqlite:///{tmp_path / 'auth.db'}", service_access_token="test-access", _env_file=None)
    with TestClient(create_app(settings)) as client:
        query = {"scope": "comparison", "section": "rent", "area_codes": ["3120052"]}
        assert client.get("/api/v1/config").json()["llm_auth_required"]
        assert client.post("/api/v1/explanations", json=query).status_code == 401
        assert client.get("/metrics").status_code == 401
        assert client.post("/api/v1/explanations", json=query, headers={"Authorization": "Bearer test-access"}).status_code == 200
        assert client.get("/health/live").status_code == 200


def test_public_explanations_use_the_server_provider_without_a_visitor_token(tmp_path):
    async def provider(evidence):
        return content(evidence), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'public.db'}", llm_enabled=True,
                        llm_public_access=True, service_access_token="operations-only",
                        openai_api_key="server-only-key", openai_model="test", _env_file=None)
    with TestClient(create_app(settings, provider)) as client:
        config = client.get("/api/v1/config")
        assert config.json()["llm_enabled"] and not config.json()["llm_auth_required"]
        query = {"scope": "comparison", "section": "competition", "area_codes": ["3120052"]}
        result = client.post("/api/v1/explanations", json=query)
        assert result.status_code == 200 and result.json()["status"] == "completed"
        for response in (config, result):
            assert "server-only-key" not in response.text and "operations-only" not in response.text
        assert client.get("/metrics").status_code == 401
        assert client.get("/metrics", headers={"Authorization": "Bearer operations-only"}).status_code == 200


def test_comparison_prompt_inputs_partial_data_and_detail_scope(tmp_path):
    calls = []

    async def provider(evidence):
        calls.append(evidence)
        return content(evidence), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'compare.db'}", llm_enabled=True,
                        openai_api_key="test", openai_model="test", _env_file=None)
    query = {"scope": "comparison", "section": "competition", "area_codes": ["3120052", "3130310"]}
    with TestClient(create_app(settings, provider)) as client:
        result = client.post("/api/v1/explanations", json=query).json()
        assert result["status"] == "completed"
        assert {item["area_code"] for item in result["content"]["area_summaries"]} == set(query["area_codes"])
        data = {item["area_code"]: item for item in calls[0]["area_data"]}
        assert data["3120052"]["comparison"]["transaction_count"] > 0
        assert data["3130310"]["current"] is None
        for section in ("profitability", "demand", "rent"):
            payload = {**query, "section": section}
            assert client.post("/api/v1/explanations", json=payload).json()["status"] == "completed"
        assert calls[1]["area_data"][0]["current"].keys() == {"total_sales_krw", "store_count"}
        assert calls[2]["area_data"][0]["current"].keys() == {"total_sales_krw", "transaction_count"}
        assert "comparison" not in calls[2]["area_data"][0]
        assert calls[3]["area_data"][0]["rent_summary"]["monthly_rent_krw"]["used_count"] > 0
        detail = {**query, "scope": "detail", "section": "location", "location_view": "stores",
                  "area_codes": ["3120052"], "listing_id": "unused-listing"}
        assert client.post("/api/v1/explanations", json=detail).json()["status"] == "disabled"
        assert len(calls) == 4

def test_detail_generation_reused_by_another_server(tmp_path):
    calls = []

    async def provider(evidence):
        calls.append(evidence)
        key = next(key for key in ("observations", "distribution", "rental_count") if key in evidence["facts"])
        return ExplanationContent(
            summary="자료를 설명합니다.",
            blocks=[ExplanationBlock(title="지표", text="제공된 지표를 설명합니다.", evidence_ids=[key])],
            caveats=[],
        ), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'detail.db'}", llm_enabled=True,
                        openai_api_key="test", openai_model="test", _env_file=None)
    base = {"scope": "detail", "area_codes": ["3120052"]}
    queries = [
        {**base, "section": "profitability"},
        {**base, "section": "demand", "demand_metric": "transactions"},
        {**base, "section": "demand", "demand_metric": "floating_population"},
        {**base, "section": "location", "location_view": "rentals"},
    ]
    with TestClient(create_app(settings, provider)) as client:
        first = [client.post("/api/v1/explanations", json=query).json() for query in queries]
        assert all(result["status"] == "completed" and not result["cache_hit"] for result in first)
        assert len({result["cache_key"] for result in first}) == 4
        assert all(item["page"]["scope"] == "detail" for item in calls)
        assert all("nearby_stores" not in item["facts"] for item in calls)

    with TestClient(create_app(settings, provider)) as client:
        for query, original in zip(queries, first):
            result = client.post("/api/v1/explanations", json=query).json()
            assert result["cache_hit"] and result["content"] == original["content"]
    assert len(calls) == 4

def test_detail_connection_keeps_comparison_cache_separate(tmp_path):
    async def provider(evidence):
        if evidence.get("scope") == "comparison":
            return content(evidence), {}
        return ExplanationContent(
            summary="자료를 설명합니다.",
            blocks=[ExplanationBlock(title="지표", text="매출 자료를 설명합니다.", evidence_ids=["observations"])],
            caveats=[],
        ), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'comparison.db'}",
                        llm_enabled=True, openai_api_key="test", openai_model="test", _env_file=None)
    with TestClient(create_app(settings, provider)) as client:
        db = client.app.state.db
        detail_store = create_engine(f"sqlite:///{tmp_path / 'detail.db'}")
        try:
            ExplanationRow.__table__.create(detail_store)
            db.detail_session = sessionmaker(detail_store)
            base = {"area_codes": ["3120052"], "section": "profitability"}
            comparison = client.post("/api/v1/explanations", json={**base, "scope": "comparison"}).json()
            detail = client.post("/api/v1/explanations", json={**base, "scope": "detail"}).json()
            assert comparison["status"] == detail["status"] == "completed"
            with db.session() as session:
                assert session.scalars(select(ExplanationRow.key)).all() == [comparison["cache_key"]]
            with db.detail_session() as session:
                assert session.scalars(select(ExplanationRow.key)).all() == [detail["cache_key"]]
        finally:
            detail_store.dispose()


def test_cafe_overview_uses_screen_evidence_and_caches_prioritized_links(tmp_path):
    calls = []

    async def provider(evidence):
        calls.append(evidence)
        return CafeOverviewContent(
            concern_answers=[{"concern": key, "text": "선택한 기준에서 후보의 차이를 설명합니다."}
                             for key in evidence["concerns"]],
            paragraphs=["개발용 가상 자료에서는 매출이 높은 곳에 카페도 많습니다."],
            links=[{"target": "sales", "label": "실제 매출 보기"}],
        ), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'cafe.db'}", llm_enabled=True,
                        openai_api_key="test", openai_model="test", _env_file=None)
    comparison = {"section": "cafe_overview", "scope": "comparison", "area_codes": ["3120052", "3120104"],
                  "concerns": ["demand", "sales"]}
    with TestClient(create_app(settings, provider)) as client:
        first = client.post("/api/v1/explanations", json=comparison).json()
        assert first["status"] == "completed"
        cached = client.post("/api/v1/explanations", json={**comparison, "area_codes": comparison["area_codes"][::-1]}).json()
        assert cached["cache_hit"] and cached["content"] == first["content"]
        assert first["content"]["links"] == [{"target": "sales", "label": "실제 매출 보기"}]
        assert [answer["concern"] for answer in first["content"]["concern_answers"]] == ["demand", "sales"]
        assert calls[0]["concerns"] == ["demand", "sales"]
        assert calls[0]["areas"][0]["city_top_percent"]["sales"] is not None
        assert len(calls[0]["areas"][0]["recent_four_quarters"]) == 4
        assert "average_10_pyeong_monthly_rent_krw" in calls[0]["areas"][0]["rent"]
        assert "forecast_yoy_pct" in calls[0]["areas"][0]
        assert "store_structure" in calls[0]["areas"][0]

        changed = client.post("/api/v1/explanations", json={**comparison, "concerns": ["sales", "demand"]}).json()
        assert changed["cache_key"] != first["cache_key"]
        detail = {**comparison, "scope": "detail", "area_codes": ["3120052"], "concerns": []}
        detail_result = client.post("/api/v1/explanations", json=detail).json()
        assert detail_result["status"] == "completed" and detail_result["content"]["concern_answers"] == []
        facts = calls[2]["areas"][0]
        assert facts["observed_sales"] and facts["forecast_sales"] and facts["customer_distributions"]
        assert "customer_peaks" in facts and "forecast_yoy_by_quarter" in facts
        assert "median_10_pyeong_monthly_rent_krw" in facts["rent"]
        assert "first_floor" in facts["rent"]
        assert client.post("/api/v1/explanations", json={**detail, "area_codes": ["3130310"]}).json()["status"] == "unavailable"
        assert client.post("/api/v1/explanations", json={**comparison, "concerns": ["sales", "sales"]}).status_code == 422
        assert len(calls) == 3


def test_cafe_overview_rejects_repeated_links_and_recovers_on_retry(tmp_path):
    async def provider(_):
        return CafeOverviewContent(
            concern_answers=[
                {"concern": "sales", "text": "매출 흐름을 설명합니다."},
                {"concern": "demand", "text": "손님 분포를 설명합니다."},
            ],
            paragraphs=["개발용 가상 자료 해설입니다."],
            links=[{"target": "sales", "label": "매출 보기"}] * 2,
        ), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'invalid-links.db'}", llm_enabled=True,
                        openai_api_key="test", openai_model="test", _env_file=None)
    query = {"section": "cafe_overview", "scope": "detail", "area_codes": ["3120052"], "concerns": ["sales", "demand"]}
    with TestClient(create_app(settings, provider)) as client:
        response = client.post("/api/v1/explanations", json=query)
        assert response.status_code == 502 and response.json()["status"] == "failed"
        assert client.get("/api/v1/areas/3120052/analysis").status_code == 200

        async def incomplete_provider(evidence):
            result, _ = await provider(evidence)
            result.links.pop()
            result.concern_answers.pop()
            return result, {}

        client.app.state.explanations.provider = incomplete_provider
        response = client.post("/api/v1/explanations", json=query)
        assert response.status_code == 502

        async def valid_provider(evidence):
            result, _ = await provider(evidence)
            result.links.pop()
            return result, {}

        client.app.state.explanations.provider = valid_provider
        response = client.post("/api/v1/explanations", json=query)
        assert response.status_code == 200 and response.json()["status"] == "completed"


def test_cafe_overview_returns_long_commentary_with_metrics_for_five_candidates(tmp_path):
    long_answer = "기존 카페 월평균 매출은 약 2,320만 원으로 서울 상위 7%입니다. " + "전망과 임대 부담을 함께 살펴볼 만합니다. " * 12
    long_summary = "같은 후보라도 우선 고민에 따라 먼저 볼 곳과 차선이 달라집니다. " * 16

    async def provider(evidence):
        assert len(evidence["areas"]) == 5
        assert any(area["current"]["sales"] is None for area in evidence["areas"])
        return CafeOverviewContent(
            concern_answers=[{"concern": "sales", "text": long_answer}],
            paragraphs=[long_summary],
            links=[{"target": "sales", "label": "매출 보기"}],
        ), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'long.db'}", llm_enabled=True,
                        openai_api_key="test", openai_model="test", _env_file=None)
    query = {"section": "cafe_overview", "scope": "comparison",
             "area_codes": ["3120052", "3120104", "3120100", "3120050", "3130310"], "concerns": ["sales"]}
    with TestClient(create_app(settings, provider)) as client:
        response = client.post("/api/v1/explanations", json=query)
        assert response.status_code == 200
        assert response.json()["content"]["concern_answers"][0]["text"] == long_answer
        assert response.json()["content"]["paragraphs"] == [long_summary]
        assert client.post("/api/v1/explanations", json=query).json()["cache_hit"]


def test_cafe_overview_retries_validation_once_and_caches_the_corrected_result(tmp_path):
    calls = []

    async def provider(evidence):
        calls.append(evidence)
        return CafeOverviewContent(
            concern_answers=[] if len(calls) == 1 else [{"concern": "sales", "text": "서울 상위권 매출입니다."}],
            paragraphs=["개발용 가상 자료 해설입니다."],
            links=[{"target": "sales", "label": "매출 보기"}],
        ), {}

    settings = Settings(database_url=f"sqlite:///{tmp_path / 'corrected.db'}", llm_enabled=True,
                        openai_api_key="test", openai_model="test", _env_file=None)
    query = {"section": "cafe_overview", "scope": "detail", "area_codes": ["3120052"], "concerns": ["sales"]}
    with TestClient(create_app(settings, provider)) as client:
        response = client.post("/api/v1/explanations", json=query)
        assert response.status_code == 200 and response.json()["status"] == "completed"
        assert len(calls) == 2
        assert client.post("/api/v1/explanations", json=query).json()["cache_hit"]
        assert len(calls) == 2
