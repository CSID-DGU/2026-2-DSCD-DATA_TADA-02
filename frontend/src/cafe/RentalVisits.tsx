import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { CONCERNS, METRICS, measure, metricValue, money, quarterLabel, usableMonthlyRent, type Concern } from '../cafeMetrics';
import { MenuList } from '../LocationStores';
import { LocationMap } from '../Maps';
import type { Area, Bin, Detail, MarketArea, Rental, Store } from '../types';
import { byVisitPriority, mostCommon, rentalBudgetValues, visitMetrics, type VisitBudget } from './visitMetrics';
import {
  facilitiesInVisit, visitDistance, VISIT_FACILITY_RADIUS, VISIT_RENTAL_RADIUS, VISIT_ROUTE_RADIUS, type VisitFacility,
} from './visitGeometry';
import { VisitWalk, type WalkOrigin, type WalkRoute } from './VisitWalk';

const facilitySnapshotUrl = new URL('./seoul-visit-facilities.json', import.meta.url);
const LABELS = { sales: '매출', demand: '손님', competition: '점포 수' } as const;
const BASES = {
  sales: '상권 / 카페 한 곳 월평균 매출',
  demand: '상권 / 카페 한 곳 하루 평균 결제',
  competition: `매물 반경 ${VISIT_RENTAL_RADIUS}m / 수집된 카페`,
} as const;
const EMPTY_STORES: Store[] = [];
const EMPTY_FACILITIES: VisitFacility[] = [];
const noop = () => {};
const listingRent = (rent: number | null) => usableMonthlyRent(rent) ? money(rent) : '확인 필요';

function nearby(rental: Rental, quarter: string, signal: AbortSignal) {
  const query = new URLSearchParams({ listing_id: rental.id, radius_m: String(VISIT_RENTAL_RADIUS), quarter });
  return api<Store[]>(`/areas/${encodeURIComponent(rental.area_code)}/nearby-stores?${query}`, { signal });
}

const BUDGET_FIELDS = [
  { key: 'rent', label: '월세 상한', step: 10 },
  { key: 'deposit', label: '보증금 상한', step: 100 },
] as const;

export function RentalVisits({ rentals, areas, market, marketPending, quarter, concerns, budget, onBudget, onOpen, onRemove, onBack }: {
  rentals: Rental[]; areas: Map<string, Area>; market: Map<string, MarketArea>; quarter: string; concerns: Concern[];
  marketPending: boolean;
  budget: VisitBudget; onBudget: (budget: VisitBudget) => void;
  onOpen: (rental: Rental) => void; onRemove: (rental: Rental) => void; onBack: () => void;
}) {
  const [counts, setCounts] = useState<Record<string, number | 'missing'>>({});
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let cursor = 0;
    async function load() {
      while (!controller.signal.aborted && cursor < rentals.length) {
        const rental = rentals[cursor++];
        try {
          const stores = await nearby(rental, quarter, controller.signal);
          if (!controller.signal.aborted) setCounts(values => ({ ...values, [rental.id]: stores.length }));
        } catch {
          if (!controller.signal.aborted) setCounts(values => ({ ...values, [rental.id]: 'missing' }));
        }
      }
    }
    for (let i = 0; i < Math.min(4, rentals.length); i++) void load();
    return () => controller.abort();
  }, [rentals, quarter, attempt]);

  const visibleRentals = useMemo(() => rentals.filter(rental => {
    const costs = rentalBudgetValues(rental);
    return BUDGET_FIELDS.every(({ key }) => budget[key] == null || costs[key] != null && costs[key] <= budget[key]);
  }), [budget, rentals]);
  const highestCosts = useMemo(() => rentals.reduce<VisitBudget>((highest, rental) => {
    const { rent, deposit } = rentalBudgetValues(rental);
    return {
      rent: rent == null ? highest.rent : Math.max(rent, highest.rent ?? 0),
      deposit: deposit == null ? highest.deposit : Math.max(deposit, highest.deposit ?? 0),
    };
  }, { rent: null, deposit: null }), [rentals]);
  const rows = visibleRentals.map(rental => {
    const count = counts[rental.id];
    return { rental, count, metrics: visitMetrics(market.get(rental.area_code), quarter, typeof count === 'number' ? count : undefined) };
  });
  const sortingPending = concerns.some(concern => concern === 'competition'
    ? rows.some(row => row.count === undefined) : marketPending);
  const sortedRows = sortingPending ? rows : rows.sort((a, b) => byVisitPriority(a.metrics, b.metrics, concerns));
  const mapArea = visibleRentals.map(item => areas.get(item.area_code)).find(area => area != null);
  const focusRow = useCallback((id: string) => {
    setSelected(id);
    document.getElementById(`visit-row-${id}`)?.scrollIntoView({ block: 'nearest' });
  }, []);

  return <div className="rental-visits">
    <button className="link" onClick={onBack}>← 상권으로 돌아가기</button>
    <header className="visit-heading"><h1>답사 후보 <span>{rentals.length}</span></h1>
      <p className="muted">여러 상권에서 담은 임대 매물을 비교하고, 직접 가 볼 곳을 골라요.</p></header>
    {rentals.length === 0 ? <section className="panel visit-empty">
      <h2>담은 매물이 없어요</h2><p className="muted">상권 상세 분석의 임대 매물에서 답사 후보를 담을 수 있어요.</p>
      <button className="primary" onClick={onBack}>상권으로 가기</button>
    </section> : <>
      <section className="panel visit-controls" aria-label="답사 후보 비교 조건">
        <div className="visit-controls-head"><h2>임대 예산</h2>
          {BUDGET_FIELDS.some(({ key }) => budget[key] != null) &&
            <button type="button" className="link" onClick={() => onBudget({ rent: null, deposit: null })}>예산 초기화</button>}
        </div>
        <div className="visit-filters">{BUDGET_FIELDS.map(({ key, label, step }) => {
          const limit = (Math.ceil(Math.max(highestCosts[key] ?? 0, budget[key] ?? 0) / step) + 1) * step;
          const amount = budget[key];
          const display = amount == null ? '제한 없음' : `${measure(amount, '만 원')} 이하`;
          return <div className="visit-budget" key={key}>
            <label htmlFor={`visit-budget-${key}`}>{label}</label><output htmlFor={`visit-budget-${key}`}>{display}</output>
            <input type="range" id={`visit-budget-${key}`} min={0} max={limit} step={step} value={amount ?? limit}
              aria-valuetext={display} disabled={highestCosts[key] == null}
              onChange={event => {
                const value = event.currentTarget.valueAsNumber;
                onBudget({ ...budget, [key]: value === limit ? null : value });
              }} />
          </div>;
        })}</div>
        {concerns.length > 0 && <p className="visit-priorities">비교 순서 {concerns.map(concern => LABELS[concern]).join(' → ')}</p>}
      </section>
      <div className="visit-list-heading"><h2>매물 {visibleRentals.length}건</h2><p className="muted small">매출과 결제는 {quarterLabel(quarter)} 상권 통계예요.</p></div>
      {!visibleRentals.length ? <p className="panel visit-empty">예산 안에 드는 매물이 없어요.</p>
        : <div className="visit-layout visit-layout-list">
          <ol className="visit-list" aria-label="비교한 매물 목록">{sortedRows.map(({ rental, count, metrics }, index) => <li key={rental.id}
            id={`visit-row-${rental.id}`} className={`panel visit-row${selected === rental.id ? ' visit-row-selected' : ''}`}>
            <header>
              <div><p className="visit-area">{!sortingPending && concerns.length > 0 && `${index + 1}위 / `}{areas.get(rental.area_code)?.name ?? '상권 정보 없음'}</p><h3>{rental.title}</h3></div>
              <button type="button" className="link" aria-label={`후보에서 빼기: ${rental.title}`} onClick={() => onRemove(rental)}>빼기</button>
            </header>
            <p className="visit-rent"><strong>월세 {listingRent(rental.monthly_rent_krw)}</strong> / 보증금 {money(rental.deposit_krw)}</p>
            <dl className="visit-metrics">{[...concerns, ...CONCERNS.filter(metric => !concerns.includes(metric))].map(metric =>
              <div key={metric} className={concerns[0] === metric ? 'visit-metric-primary' : undefined}>
                <dt>{LABELS[metric]}</dt><dd>{(metric === 'competition' ? count === undefined : marketPending) ? '불러오는 중'
                  : measure(metrics[metric], METRICS[metric].unit)}</dd><small>{BASES[metric]}</small>
              </div>)}</dl>
            <button className="primary" onClick={() => onOpen(rental)}>이 매물 답사 안내</button>
          </li>)}</ol>
          {mapArea && <aside className="visit-list-map"><LocationMap area={mapArea} rentals={visibleRentals} stores={EMPTY_STORES}
            selectedRentalId={selected} selectedStoreId="" hovered={null} onSelectRental={focusRow} onSelectStore={noop}
            demo={visibleRentals[0].is_demo} /></aside>}
        </div>}
      {sortedRows.some(row => row.count === 'missing') && <p className="notice alert" role="status">일부 매물의 주변 카페를 불러오지 못했어요.
        {' '}<button onClick={() => setAttempt(value => value + 1)}>다시 시도</button></p>}
    </>}
  </div>;
}

function Peak({ label, bins }: { label: string; bins?: Bin[] }) {
  const peak = mostCommon(bins);
  return <div><dt>{label}</dt><dd>{peak.length ? peak.map(bin => `${bin.label}${bin.share_pct == null ? '' : ` ${measure(bin.share_pct, '')}%`}`).join(', ')
    : '자료 없음'}</dd></div>;
}

const AMERICANO = /^(?:(?:iced?|hot|아이스|핫))*아메리카노(?:(?:iced?|hot|아이스|핫))*$/i;
function americanoReferences(stores: Store[] | undefined) {
  return (stores ?? []).flatMap(store => {
    const prices = store.menu.filter(item => item.price_krw != null && item.price_krw > 0
      && AMERICANO.test(item.name.normalize('NFKC').replace(/[\s()/[\]-]/g, ''))).map(item => item.price_krw!);
    return prices.length ? [{ name: store.name, price: Math.min(...prices) }] : [];
  }).sort((a, b) => a.price - b.price);
}

function SalesEvidence({ detail, rental, stores, quarter }: { detail?: Detail; rental: Rental; stores?: Store[]; quarter: string }) {
  const monthly = metricValue('sales', detail?.current, quarter);
  const rent = usableMonthlyRent(rental.monthly_rent_krw) ? rental.monthly_rent_krw : null;
  const ratio = rent != null && monthly != null && monthly > 0 ? rent / (monthly * 10_000) * 100 : null;
  const prices = americanoReferences(stores);
  const low = prices[0], high = prices.at(-1);
  const middle = (prices.length - 1) / 2;
  const median = prices.length ? (prices[Math.floor(middle)].price + prices[Math.ceil(middle)].price) / 2 : null;
  return <>
    <h4>상권 평균에 비춰 월세 부담을 살펴봐요</h4>
    <dl className="visit-facts">
      <div><dt>상권 카페 한 곳 월평균 매출</dt><dd>{measure(monthly, '만 원')}</dd></div>
      <div><dt>광고 월세</dt><dd>{listingRent(rental.monthly_rent_krw)}</dd></div>
      {ratio != null && <div><dt>상권 평균 매출 대비 월세</dt><dd>{measure(ratio, '')}%</dd></div>}
    </dl>
    {ratio != null && <p>이 매물의 월세 {money(rent)}은 {quarterLabel(quarter)} 상권 카페 한 곳 월평균 매출 {measure(monthly, '만 원')}의 {measure(ratio, '')}%예요.
      계약 조건을 볼 때는 관리비와 권리금도 함께 확인해 보세요.</p>}
    {ratio == null && detail && <p>월세와 상권 평균 매출의 비율을 계산하려면 두 수치가 모두 필요해요.</p>}
    {low && high && <p className="visit-evidence">지도에 표시된 카페의 일반 아메리카노 가격은 {low.name} {measure(low.price, '원')}
      {high.name !== low.name && `, ${high.name} ${measure(high.price, '원')}`}{high.name !== low.name ? '에서 확인했어요.' : '이에요.'}
      {median != null && rent != null && ` ${prices.length === 1 ? '이 가격' : `확인된 매장 ${prices.length}곳의 가격 중앙값 ${measure(median, '원')}`}으로 월세에 해당하는 판매 금액을 내려면 한 달에 약 ${measure(Math.ceil(rent / median), '잔')}이 필요해요. 월세 이외 비용은 제외했어요.`}</p>}
  </>;
}

type FacilityMatch = { facility: VisitFacility; cafes: Store[] };

function VisitGuide({ concern, rank, detail, stores, rental, area, quarter, origin, route, match, onShowFacility }: {
  concern: Concern; rank: number; detail?: Detail; stores?: Store[]; rental: Rental; area: Area; quarter: string; origin?: WalkOrigin;
  route?: WalkRoute; match?: FacilityMatch; onShowFacility: (id: string) => void;
}) {
  const current = detail?.current;
  const tx = detail?.demand.transactions;
  const coverage = route ? `매물 ${VISIT_RENTAL_RADIUS}m와 도보 경로 양옆 ${VISIT_ROUTE_RADIUS}m` : `매물 반경 ${VISIT_RENTAL_RADIUS}m`;
  return <section className="panel visit-guide">
    <h3><small>{rank}순위</small>{' '}{LABELS[concern]}</h3>
    {concern === 'sales' && <SalesEvidence detail={detail} rental={rental} stores={stores} quarter={quarter} />}
    {concern === 'demand' && <>
      <h4>사람들이 매물 앞까지 오는 길을 걸어 봐요</h4>
      <p className="muted small">{area.name} 상권 카페의 {quarterLabel(quarter)} 결제 통계예요. 요일, 시간대, 연령대는 각각 비중이 가장 큰 구간을 표시해요.</p>
      <dl className="visit-facts">
        <div><dt>카페 한 곳 하루 평균 결제</dt><dd>{measure(metricValue('demand', current, quarter), '건')}</dd></div>
        <Peak label="요일별" bins={tx?.weekday} /><Peak label="시간대별" bins={tx?.time} /><Peak label="연령대별" bins={tx?.age} />
      </dl>
      <p>결제가 많았던 시간대를 답사 시간으로 삼아 {origin ? `${origin.name}에서 매물까지` : '매물 앞과 이어지는 길을'} 걸어 보세요.
        {match && match.facility.id !== origin?.id && ` ${match.facility.name} 쪽에서 오는 사람이 매물 앞까지 이어지는지도 볼 수 있어요.`}
        {' '}길을 지나가는 사람과 카페에 들어가는 사람을 따로 세면 매물 앞에서 실제로 관찰한 흐름을 비교할 수 있어요.</p>
    </>}
    {concern === 'competition' && <>
      <h4>시설에서 매물로 오는 길에 있는 카페를 살펴봐요</h4>
      {stores && <p>{coverage} 안에서 위치가 확인된 카페는 {stores.length}곳이에요.</p>}
      {match && stores && <p>
        <button type="button" className="link visit-inline-facility" onClick={() => onShowFacility(match.facility.id)}>{match.facility.name} 지도에서 보기</button>
        {match.cafes.length ? ` 시설 위치에서 ${VISIT_FACILITY_RADIUS}m 안에 ${match.cafes.slice(0, 2).map(cafe => cafe.name).join(', ')}${match.cafes.length > 2 ? ` 등 ${match.cafes.length}곳` : ''}이 있어요. 시설에서 매물로 걸을 때 이 카페가 같은 길에서 보이는지, 어느 방향에서 손님이 들어오는지 살펴보세요.`
          : ` 시설 위치에서 ${VISIT_FACILITY_RADIUS}m 안에 지도에 표시된 카페가 없어요. 길 건너편이나 새로 문을 연 점포가 있는지 현장에서 살펴보세요.`}
      </p>}
      {!match && stores && <p>이 범위에서 지도에 등록된 주요 시설을 찾지 못했어요. 지도에 표시된 카페가 매물로 들어오는 길에 있는지 살펴보세요.</p>}
    </>}
  </section>;
}

export function RentalVisit({ rental, areas, quarter, concerns, onBack, onReport }: {
  rental: Rental | undefined; areas: Map<string, Area>; quarter: string; concerns: Concern[];
  onBack: () => void; onReport: (code: string) => void;
}) {
  const area = rental ? areas.get(rental.area_code) : undefined;
  const [data, setData] = useState<{ detail?: Detail; stores?: Store[]; detailFailed?: boolean; storesFailed?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  const [origin, setOrigin] = useState<WalkOrigin>();
  const [route, setRoute] = useState<WalkRoute>();
  const [selectedStore, setSelectedStore] = useState('');
  const [selectedFacility, setSelectedFacility] = useState('');
  const [facilities, setFacilities] = useState<VisitFacility[]>();
  const [facilitiesFailed, setFacilitiesFailed] = useState(false);
  const [routeEvidence, setRouteEvidence] = useState<{ route: WalkRoute; stores?: Store[]; failed?: boolean }>();
  const rentals = useMemo(() => rental ? [rental] : [], [rental]);

  useEffect(() => {
    if (!rental) return;
    const controller = new AbortController();
    const signal = controller.signal;
    api<Detail>(`/areas/${encodeURIComponent(rental.area_code)}/analysis?quarter=${encodeURIComponent(quarter)}`, { signal })
      .then(detail => { if (!signal.aborted) setData(value => ({ ...value, detail })); })
      .catch(() => { if (!signal.aborted) setData(value => ({ ...value, detailFailed: true })); });
    nearby(rental, quarter, signal)
      .then(stores => { if (!signal.aborted) setData(value => ({ ...value, stores })); })
      .catch(() => { if (!signal.aborted) setData(value => ({ ...value, storesFailed: true })); });
    return () => controller.abort();
  }, [rental, quarter, attempt]);

  useEffect(() => {
    if (!rental || rental.is_demo) return;
    const controller = new AbortController();
    fetch(facilitySnapshotUrl, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('Facility snapshot unavailable');
      const snapshot: { points: [string, string, number, number, string][] } = await response.json();
      if (controller.signal.aborted) return;
      setFacilities(snapshot.points.map(([id, name, lat, lon, kind]) => ({
        id, name, latitude: lat, longitude: lon, kind,
      })));
    }).catch(() => { if (!controller.signal.aborted) setFacilitiesFailed(true); });
    return () => controller.abort();
  }, [rental]);

  useEffect(() => {
    if (!rental || !route) return;
    const controller = new AbortController();
    const signal = controller.signal;
    api<Store[]>(`/areas/${encodeURIComponent(rental.area_code)}/visit-stores?quarter=${encodeURIComponent(quarter)}`, {
      method: 'POST', body: JSON.stringify({ listing_id: rental.id, path: route.points }), signal,
    }).then(stores => { if (!signal.aborted) setRouteEvidence({ route, stores }); })
      .catch(() => { if (!signal.aborted) setRouteEvidence({ route, failed: true }); });
    return () => controller.abort();
  }, [rental, route, quarter, attempt]);

  const onRoute = useCallback((next: WalkRoute | undefined) => {
    setRoute(next); setRouteEvidence(undefined); setSelectedFacility(''); setSelectedStore('');
  }, []);
  const routeResult = route === routeEvidence?.route ? routeEvidence : undefined;
  const stores = routeResult?.stores ?? data.stores;
  const mapFacilities = useMemo(() => {
    if (!rental || rental.is_demo) return EMPTY_FACILITIES;
    const station = origin ? [{ ...origin, kind: origin.type === 'exit' ? '지하철 출구' : '지하철역' }] : [];
    return facilitiesInVisit([...station, ...(facilities ?? EMPTY_FACILITIES)], rental, route?.points);
  }, [rental, origin, facilities, route]);
  const matches = useMemo(() => mapFacilities.map(facility => ({
    facility, cafes: (stores ?? EMPTY_STORES).filter(store => visitDistance(facility, store) <= VISIT_FACILITY_RADIUS),
  })), [mapFacilities, stores]);
  const focus = matches.find(match => match.facility.id === selectedFacility) ?? matches[0];
  const highlightFacility = useCallback((id: string) => { setSelectedFacility(id); setSelectedStore(''); }, []);
  const focusedCafes = useMemo(() => new Set(focus?.cafes.map(store => store.id)), [focus]);
  const overlay = useMemo(() => ({
    facilities: mapFacilities, active: focus?.facility, cafes: focusedCafes, onSelect: highlightFacility,
  }), [mapFacilities, focus, focusedCafes, highlightFacility]);
  const showFacility = (id: string) => {
    highlightFacility(id);
    document.getElementById('visit-context-map')?.scrollIntoView({ block: 'nearest' });
  };

  if (!rental || !area) return <section className="panel visit-empty">
    <h1>답사 후보에서 매물을 찾을 수 없어요</h1><button onClick={onBack}>답사 후보 돌아가기</button>
  </section>;

  const selected = stores?.find(store => store.id === selectedStore);
  const unavailable = data.detail && !data.detail.rentals.some(item => item.id === rental.id);
  return <div className="rental-visits">
    <button className="link" onClick={onBack}>← 답사 후보</button>
    <header className="visit-heading">
      <p className="visit-area">{area.name} / {area.district}</p><h1>{rental.title}</h1>
      <p className="visit-rent"><strong>월세 {listingRent(rental.monthly_rent_krw)}</strong> / 보증금 {money(rental.deposit_krw)} / {measure(rental.area_m2, '㎡')}</p>
      <div className="visit-heading-links">
        <button className="link" onClick={() => onReport(area.code)}>상권 상세 보기</button>
        {rental.source_url && <a href={rental.source_url} target="_blank" rel="noreferrer">광고 원문 ↗</a>}
      </div>
    </header>
    {unavailable && <p className="notice alert" role="status">현재 상권 목록에서 광고를 찾을 수 없어 저장 당시 위치와 임대 조건을 표시해요.</p>}
    <div className="visit-layout visit-layout-guide">
      <div className="visit-guide-column">
        {(!data.detail && !data.detailFailed || !data.stores && !data.storesFailed) &&
          <p className="muted small" role="status">상권과 주변 카페 자료를 불러오고 있어요.</p>}
        {(data.detailFailed || data.storesFailed) && <p className="notice alert" role="alert">
          {data.detailFailed ? '상권 통계' : ''}{data.detailFailed && data.storesFailed ? '와 ' : ''}{data.storesFailed ? '주변 카페' : ''} 자료를 불러오지 못했어요.
          {' '}<button onClick={() => {
            setData(previous => ({ ...previous, detailFailed: false, storesFailed: false }));
            setAttempt(value => value + 1);
          }}>다시 시도</button></p>}
        {concerns.map((concern, index) => <VisitGuide key={concern} concern={concern} rank={index + 1}
          detail={data.detail} stores={route && !routeResult ? undefined : stores} area={area} rental={rental} quarter={quarter}
          origin={origin} route={routeResult?.stores ? route : undefined} match={focus} onShowFacility={showFacility} />)}
        {!concerns.includes('sales') && <section className="panel visit-guide" aria-label="임대 조건과 주변 가격">
          <h3>임대 조건과 주변 가격</h3>
          <SalesEvidence detail={data.detail} rental={rental} stores={route && !routeResult ? undefined : stores} quarter={quarter} />
        </section>}
      </div>
      <div className="visit-map-column">
        <VisitWalk rental={rental} onOrigin={setOrigin} onRoute={onRoute} />
        <div id="visit-context-map"><LocationMap area={area} rentals={rentals} stores={stores ?? EMPTY_STORES} radius={VISIT_RENTAL_RADIUS}
          selectedRentalId={rental.id} selectedStoreId={selectedStore} hovered={null} onSelectRental={noop}
          onSelectStore={setSelectedStore} demo={rental.is_demo} walkOrigin={route ? origin : undefined} walkRoute={route} visitOverlay={overlay} /></div>
        {route && !routeResult && <p className="muted small" role="status">도보 경로 가까이의 카페를 찾고 있어요.</p>}
        {routeResult?.failed && <p className="notice alert" role="alert">경로 주변 카페를 불러오지 못했어요. 매물 100m 안의 카페를 표시해요.
          {' '}<button onClick={() => { setRouteEvidence(undefined); setAttempt(value => value + 1); }}>다시 시도</button></p>}
        {facilitiesFailed && <p className="notice alert" role="status">주요 시설을 불러오지 못했어요.</p>}
        {matches.length > 0 && <section className="panel visit-place-panel" aria-label="지도에 표시된 주요 시설">
          <h2>지도에 표시된 주요 시설</h2>
          <div className="visit-facilities">{matches.map(({ facility }) => <button key={facility.id} type="button"
            aria-pressed={focus?.facility.id === facility.id} onClick={() => highlightFacility(facility.id)}>{facility.name}</button>)}</div>
          {focus && <p className="muted small">{focus.facility.kind} 위치 기준 {VISIT_FACILITY_RADIUS}m
            {focus.cafes.length ? ' 안에서 확인된 카페에 초록색 표시를 더했어요.' : ' 안에 지도에 표시된 카페가 없어요.'}</p>}
        </section>}
        {selected && <section className="panel visit-place-panel">
          <h2>{selected.name}</h2>
          {selected.address && <p className="muted small">{selected.address}</p>}
          {selected.brand && <p className="muted small">확인된 브랜드 {selected.brand}</p>}
          {selected.menu.length > 0 && <MenuList items={selected.menu} />}
          {selected.source_url && <a href={selected.source_url} target="_blank" rel="noreferrer">카페 정보 원문 ↗</a>}
        </section>}
      </div>
    </div>
  </div>;
}
