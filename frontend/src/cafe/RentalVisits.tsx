import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { CONCERNS, METRICS, measure, metricValue, money, offsetQuarter, quarterLabel, usableMonthlyRent, type Concern } from '../cafeMetrics';
import { LocationMap } from '../Maps';
import type { Area, Bin, Detail, MarketArea, Rental, Store } from '../types';
import { byVisitPriority, mostCommon, rentalBudgetValues, visitMetrics, type VisitBudget } from './visitMetrics';
import { VISIT_RENTAL_RADIUS } from './visitGeometry';
import { VisitWalk, type ObservationRoute } from './VisitWalk';

const LABELS = { sales: '매출', demand: '손님', competition: '점포 수' } as const;
const BASES = {
  sales: '상권 / 카페 한 곳 월평균 매출',
  demand: '상권 / 카페 한 곳 하루 평균 결제',
  competition: `매물 반경 ${VISIT_RENTAL_RADIUS}m / 수집된 카페`,
} as const;
const EMPTY_STORES: Store[] = [];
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

function Peak({ label, bins, status, daily = false }: { label: string; bins: Bin[]; status?: string; daily?: boolean }) {
  const value = bins.map(bin => {
    if (daily) return `${bin.label}요일 ${measure(bin.value, '건')}`;
    return bin.share_pct == null ? bin.label : `${bin.label} ${measure(bin.share_pct, '')}%`;
  }).join(', ') || '자료 없음';
  return <div><dt>{label}</dt><dd>{status ?? value}</dd></div>;
}

const TIME_OBSERVATIONS: Record<string, string> = {
  '00~06시': '늦게까지 운영하는 가게나 이른 첫차를 오가는 사람이 있을 수 있어요. 문을 연 카페가 있는지, 밤이나 새벽에도 매물 앞길을 이용하는지 살펴보세요.',
  '06~11시': '출근이나 등교 중 커피를 사 가는 손님이 있을 수 있어요. 사람들이 매물 쪽 인도로 걷는지, 가까운 카페에서 음료를 사서 바로 나오는지 살펴보세요.',
  '11~14시': '점심 식사 뒤 커피를 사러 나오는 사람이 있을 수 있어요. 근처 식당에서 나온 발길이 매물 앞까지 이어지는지, 주변 카페에 주문이 한꺼번에 들어오는지 살펴보세요.',
  '14~17시': '하교나 오후 약속을 전후해 카페를 찾는 사람이 있을 수 있어요. 주변 카페에서 자리에 앉는 손님과 음료를 사서 나가는 손님 중 어느 쪽이 많은지 살펴보세요.',
  '17~21시': '퇴근이나 하교, 저녁 약속 전후에 카페를 찾는 사람이 있을 수 있어요. 해 질 무렵에도 매물 앞까지 발길이 이어지는지 살펴보세요.',
  '21~24시': '저녁 모임을 마치고 커피를 찾는 사람이 있을 수 있어요. 주변 카페가 몇 시까지 문을 열고 그때도 매물 앞 골목에 사람들이 오가는지 살펴보세요.',
};

function DemandEvidence({ detail, area, quarter, status }: { detail?: Detail; area: Area; quarter: string; status?: string }) {
  const tx = detail?.demand.transactions;
  const weekdays = mostCommon(tx?.weekday);
  const times = mostCommon(tx?.time);
  const ages = mostCommon(tx?.age);
  const weekday = weekdays.length === 1 ? weekdays[0].label : undefined;
  const time = times.length === 1 ? times[0].label : undefined;
  const age = ages.length === 1 ? ages[0].label : undefined;
  const visitSlot = [weekday && `${weekday}요일`, time].filter(Boolean).join(' ');
  const otherDays = weekday && (weekday === '토' || weekday === '일' ? '평일' : '주말');

  return <>
    <h4>결제가 많은 시간대에 매물 앞을 살펴봐요</h4>
    <p className="muted small">{area.name} 상권 카페의 {quarterLabel(quarter)} 결제 통계예요. 요일, 시간대, 연령대는 각각 따로 집계한 값이에요.</p>
    <dl className="visit-facts">
      <div><dt>카페 한 곳 하루 평균 결제</dt><dd>{status ?? measure(metricValue('demand', detail?.current, quarter), '건')}</dd></div>
      <Peak label="일평균 결제가 가장 많은 요일" bins={weekdays} status={status} daily />
      <Peak label="결제 비중이 가장 높은 시간대" bins={times} status={status} />
      <Peak label="결제 비중이 가장 높은 연령대" bins={ages} status={status} />
    </dl>
    {!status && <>
      {visitSlot && <p><strong>{visitSlot}</strong>에 먼저 가 보세요.</p>}
      {times.length > 1 && <p>결제가 가장 많은 시간대가 여러 개예요. 표시된 시간대 중 갈 수 있는 때를 골라 보세요.</p>}
      {time && TIME_OBSERVATIONS[time] && <p>{TIME_OBSERVATIONS[time]}</p>}
      <p>매물 앞을 지나는 사람과 주변 카페에 들어가는 사람을 따로 살펴보세요.
        {age && ` 연령대별 통계에서 비중이 가장 높았던 ${age}가 주변 카페 손님 중에도 많아 보이는지 확인해 보세요.`}</p>
      {otherDays && <p>한 번 더 갈 수 있다면 {otherDays} 같은 시간대에도 들러 매물 앞 통행과 주변 카페 손님이 얼마나 달라지는지 비교해 보세요.</p>}
    </>}
  </>;
}

function SalesEvidence({ detail, rental, quarter, status }: { detail?: Detail; rental: Rental; quarter: string; status?: string }) {
  const monthly = metricValue('sales', detail?.current, quarter);
  const rent = usableMonthlyRent(rental.monthly_rent_krw) ? rental.monthly_rent_krw : null;
  const rentRatio = (sales: number | null) => rent != null && sales != null && sales > 0
    ? `${measure(rent / (sales * 10_000) * 100, '')}%` : '자료 없음';
  const history = [0, -1, -2, -3].map(offset => {
    const period = offsetQuarter(quarter, offset);
    const observed = detail?.observations.find(row => row.quarter === period);
    return { period, sales: (offset === 0 ? monthly : null) ?? metricValue('sales', observed, period) };
  });
  return <>
    <h4>매출이 달라질 때 월세 부담을 비교해요</h4>
    <dl className="visit-facts">
      <div><dt>상권 카페 한 곳 월평균 매출</dt><dd>{status ?? measure(monthly, '만 원')}</dd></div>
      <div><dt>광고 월세</dt><dd>{listingRent(rental.monthly_rent_krw)}</dd></div>
      {rent != null && monthly != null && monthly > 0 && <div><dt>상권 평균 매출 대비 광고 월세</dt><dd>{rentRatio(monthly)}</dd></div>}
    </dl>
    {monthly != null && <p className="muted small">월평균 매출은 {quarterLabel(quarter)} 상권의 카페를 기준으로 집계한 참고값이에요.</p>}
    {history.some(row => row.sales != null) && <>
      <table className="visit-sales-history">
        <caption>최근 4분기 상권 매출과 광고 월세 비율</caption>
        <thead><tr><th scope="col">분기</th><th scope="col">카페 한 곳 월평균 매출</th><th scope="col">매출 대비 월세</th></tr></thead>
        <tbody>{history.map(({ period, sales }) => <tr key={period}>
          <th scope="row">{quarterLabel(period)}</th><td>{measure(sales, '만 원')}</td><td>{rentRatio(sales)}</td>
        </tr>)}</tbody>
      </table>
      {rent != null && <p>각 분기의 상권 매출에 이 매물의 현재 광고 월세를 적용했어요.
        {' '}답사 전에 매출이 낮았던 분기의 월세 비율을 확인해 보세요.</p>}
    </>}
    {rental.is_transfer && <p><strong>답사할 때</strong> 기존 운영자에게 월별 매출과 영업일수 자료를 요청해 보세요.
      {' '}실제 매출이 상권 평균과 얼마나 차이 나는지 비교해 보세요.</p>}
  </>;
}

function VisitGuide({ concern, rank, detail, detailStatus, stores, storesStatus, rental, area, quarter, onShowStore, onRoute }: {
  concern: Concern; rank: number; detail?: Detail; stores?: Store[]; rental: Rental; area: Area; quarter: string;
  detailStatus?: string; storesStatus?: string;
  onShowStore: (id: string) => void; onRoute: (route: ObservationRoute | undefined) => void;
}) {
  const nearest = stores?.[0];
  return <section className="panel visit-guide">
    <h3><small>{rank}순위</small>{' '}{LABELS[concern]}</h3>
    {concern === 'sales' && <SalesEvidence detail={detail} rental={rental} quarter={quarter} status={detailStatus} />}
    {concern === 'demand' && <>
      <DemandEvidence detail={detail} area={area} quarter={quarter} status={detailStatus} />
      <VisitWalk rental={rental} onRoute={onRoute} />
    </>}
    {concern === 'competition' && <>
      <h4>매물 바로 주변에 어떤 카페가 있는지 살펴봐요</h4>
      <dl className="visit-facts">
        <div><dt>매물 반경 {VISIT_RENTAL_RADIUS}m에서 위치가 확인된 카페</dt><dd>{storesStatus ?? measure(stores?.length, '곳')}</dd></div>
      </dl>
      {nearest ? <>
        <p>가장 가까운 카페는 <button type="button" className="link visit-inline-store" onClick={() => onShowStore(nearest.id)}
          aria-label={`${nearest.name} 지도에서 보기`}>{nearest.name}</button>
          {nearest.distance_m != null && ` (매물에서 직선 약 ${measure(Math.round(nearest.distance_m), 'm')})`}예요.</p>
        <p>{stores?.length === 1
          ? '매물 입구에서 이 카페까지 걸어가 영업 중인지 확인해 보세요. 같은 골목에 지도에 없는 카페도 있는지 살펴보세요.'
          : '매물 입구에서 가까운 카페부터 걸어가 보세요. 같은 골목에 있고 실제 영업 중인 카페가 몇 곳인지 확인해 보세요.'}</p>
      </> : stores && <p>수집한 위치 자료에는 카페가 0곳이에요. 매물 앞 골목과 이어지는 길에서 영업 중인 카페가 있는지 살펴보세요.</p>}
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
  const [observation, setObservation] = useState<ObservationRoute>();
  const [selectedStore, setSelectedStore] = useState('');
  const showNearbyStores = concerns.includes('demand') || concerns.includes('competition');
  const rentals = useMemo(() => rental ? [rental] : [], [rental]);

  useEffect(() => {
    if (!rental) return;
    const controller = new AbortController();
    const signal = controller.signal;
    api<Detail>(`/areas/${encodeURIComponent(rental.area_code)}/analysis?quarter=${encodeURIComponent(quarter)}`, { signal })
      .then(detail => { if (!signal.aborted) setData(value => ({ ...value, detail })); })
      .catch(() => { if (!signal.aborted) setData(value => ({ ...value, detailFailed: true })); });
    if (showNearbyStores) nearby(rental, quarter, signal)
      .then(stores => { if (!signal.aborted) setData(value => ({ ...value, stores })); })
      .catch(() => { if (!signal.aborted) setData(value => ({ ...value, storesFailed: true })); });
    return () => controller.abort();
  }, [rental, quarter, attempt, showNearbyStores]);
  const stores = showNearbyStores ? data.stores : undefined;
  const storesFailed = showNearbyStores && data.storesFailed;
  const detailPending = !data.detail && !data.detailFailed;
  const storesPending = showNearbyStores && !stores && !storesFailed;
  const detailStatus = data.detail ? undefined : detailPending ? '불러오는 중' : '불러오지 못함';
  const storesStatus = stores ? undefined : storesPending ? '불러오는 중' : '불러오지 못함';
  const activeRoute = concerns.includes('demand') ? observation : undefined;
  const showStore = (id: string) => {
    setSelectedStore(id);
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
        {(detailPending || storesPending) &&
          <p className="muted small" role="status">답사 자료를 불러오고 있어요.</p>}
        {(data.detailFailed || storesFailed) && <p className="notice alert" role="alert">
          {data.detailFailed ? '상권 통계' : ''}{data.detailFailed && storesFailed ? '와 ' : ''}{storesFailed ? '주변 카페' : ''} 자료를 불러오지 못했어요.
          {' '}<button onClick={() => {
            setData(previous => ({ ...previous, detailFailed: false, storesFailed: false }));
            setAttempt(value => value + 1);
          }}>다시 시도</button></p>}
        {concerns.map((concern, index) => <VisitGuide key={concern} concern={concern} rank={index + 1}
          detail={data.detail} detailStatus={detailStatus} stores={stores} storesStatus={storesStatus}
          area={area} rental={rental} quarter={quarter}
          onShowStore={showStore} onRoute={setObservation} />)}
      </div>
      <div className="visit-map-column">
        <div id="visit-context-map"><LocationMap area={area} rentals={rentals} stores={stores ?? EMPTY_STORES}
          radius={showNearbyStores ? VISIT_RENTAL_RADIUS : undefined}
          selectedRentalId={rental.id} selectedStoreId={selectedStore} hovered={null} onSelectRental={noop}
          onSelectStore={setSelectedStore} demo={rental.is_demo} walkOrigin={activeRoute?.origin} walkRoute={activeRoute?.route} /></div>
        {selected && <section className="panel visit-place-panel">
          <h2>{selected.name}</h2>
          {selected.address && <p className="muted small">{selected.address}</p>}
          {selected.brand && <p className="muted small">확인된 브랜드 {selected.brand}</p>}
          {selected.source_url && <a href={selected.source_url} target="_blank" rel="noreferrer">카페 정보 원문 ↗</a>}
        </section>}
      </div>
    </div>
  </div>;
}
