import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import { cityPosition, CONCERNS, METRICS, measure, metricValue, money, percent, quarterLabel, usableMonthlyRent, type Concern } from '../cafeMetrics';
import { LocationMap } from '../Maps';
import type { Area, Bin, Detail, MarketArea, Rental, Store } from '../types';
import { byVisitPriority, mostCommon, rentalBudgetValues, visitMetrics, type VisitBudget } from './visitMetrics';
import { cafesAlongRoute, VISIT_RENTAL_RADIUS, VISIT_ROUTE_RADIUS } from './visitGeometry';
import { higherSalesDay, paymentBenchmark } from './visitSales';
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

const SALES_DAYS = { weekday: '주중', weekend: '주말' } as const;
const paymentAmount = (value: number | null | undefined) => measure(value == null ? null : Math.round(value), '원');
const salesShare = (value: number | null | undefined) => value == null ? '자료 없음' : `${measure(value, '')}%`;

function SalesEvidence({ detail, area, quarter, status, market, marketPending }: {
  detail?: Detail; area: Area; quarter: string; status?: string; market?: Map<string, MarketArea>; marketPending: boolean;
}) {
  const rawPayment = detail?.current?.average_payment_krw;
  const payment = rawPayment != null && rawPayment > 0 ? rawPayment : null;
  const live = detail?.meta.data_mode === 'supabase';
  const benchmark = useMemo(() => live && market ? paymentBenchmark(market.values()) : null, [live, market]);
  const median = benchmark?.median ?? null;
  const position = payment != null && benchmark && market?.has(area.code) ? cityPosition(payment, benchmark.payments) : null;
  const split = detail?.sales_by_day_type;
  const higherSales = higherSalesDay(split);
  const weekdayPayment = split?.weekday.average_payment_krw;
  const weekendPayment = split?.weekend.average_payment_krw;
  const paymentDifference = weekdayPayment && weekendPayment ? (weekendPayment / weekdayPayment - 1) * 100 : null;

  return <>
    <h4>이 골목에서는 한 번에 얼마나 쓰고, 언제 매출이 나올까요?</h4>
    <p className="muted small">{area.name} 상권 카페의 {quarterLabel(quarter)} {live ? '통계' : '자료'}예요. 객단가는 결제 한 건당 평균 금액이에요.</p>
    <dl className="visit-facts">
      <div><dt>상권 객단가</dt><dd>{status ?? paymentAmount(payment)}</dd>{position && <small>서울 상권 중 {position}</small>}</div>
      {live && <div><dt>서울 상권 객단가 중위값</dt><dd>{marketPending ? '불러오는 중' : paymentAmount(median)}</dd>
        {median != null && <small>같은 분기 유효 상권 {measure(benchmark?.payments.length, '곳')}</small>}</div>}
    </dl>
    <table className="visit-sales-split">
      <caption>주중과 주말의 결제 금액</caption>
      <thead><tr><th scope="col">구분</th><th scope="col">객단가</th><th scope="col">분기 매출 비중</th></tr></thead>
      <tbody>{(['weekday', 'weekend'] as const).map(day => <tr key={day}>
        <th scope="row">{SALES_DAYS[day]}</th><td>{status ?? paymentAmount(split?.[day].average_payment_krw)}</td>
        <td>{status ?? salesShare(split?.[day].sales_share_pct)}</td>
      </tr>)}</tbody>
    </table>
    {!status && <>
      <p><strong>주문 한 건에 무엇을 담는지 확인하세요.</strong> 매물 주변 카페 2 ~ 3곳에서 메뉴판 가격을 적고,
        {' '}{payment != null && median != null && Math.round(payment) < Math.round(median)
          ? '음료 한 잔을 포장해 가는 주문이 많은지 보세요. 내가 팔 기본 음료 가격과 비교해 보세요.'
          : '음료 한 잔만 주문하는지, 여러 잔이나 디저트를 함께 주문하는지 보세요. 내가 팔 메뉴를 조합한 가격과 비교해 보세요.'}
        {paymentDifference != null && Math.abs(paymentDifference) >= 0.1 &&
          ` 주말 객단가는 주중 대비 ${percent(paymentDifference)}예요. ${paymentDifference > 0 ? '주말' : '주중'}에 어떤 주문 조합이 더 자주 보이는지 확인해 보세요.`}</p>
      <p><strong>같은 골목의 주중과 주말을 비교하세요.</strong>{' '}
        {higherSales === 'weekday' || higherSales === 'weekend'
          ? `하루 평균 매출이 더 높은 ${SALES_DAYS[higherSales]}에 먼저 가서, 큰길에서 보이는 주문과 소비가 매물 앞 골목의 카페까지 이어지는지 보세요. ${SALES_DAYS[higherSales === 'weekday' ? 'weekend' : 'weekday']} 같은 시간대에도 들러 비슷한 주문이 들어오는지 확인해 보세요.`
          : '주중과 주말 같은 시간대에 주변 카페의 주문 구성이 비슷한지 확인해 보세요.'}</p>
      {higherSales && split && <p className="muted small">답사 순서는 분기 매출을 주중 {split.weekday.days}일, 주말 {split.weekend.days}일로 각각 나눈 하루 평균을 기준으로 안내해요.
        {higherSales === 'similar' && ' 하루 평균 매출 차이가 10% 이내예요.'}</p>}
    </>}
  </>;
}

const cafeBrand = (cafe: Store) => cafe.brand ? `확인된 브랜드 ${cafe.brand}` : '프랜차이즈 여부 미확인';

function CafeCheck({ cafe, onShowStore }: { cafe: Store; onShowStore: (id: string) => void }) {
  const menu = cafe.menu.find(item => item.name.includes('아메리카노') && item.price_krw != null && item.price_krw > 0);
  return <li>
    <button type="button" className="link visit-inline-store" onClick={() => onShowStore(cafe.id)}
      aria-label={`${cafe.name} 지도에서 보기`}>{cafe.name}</button>
    <small>{cafeBrand(cafe)}{cafe.distance_m != null && ` / 매물에서 직선 ${measure(Math.round(cafe.distance_m), 'm')}`}</small>
    <small>{menu ? `${menu.name} ${paymentAmount(menu.price_krw)}` : '기본 음료 가격은 매장에서 확인'}</small>
  </li>;
}

function CompetitionEvidence({ stores, status, observation, walk, onShowStore }: {
  stores?: Store[]; status?: string; observation?: ObservationRoute; walk: ReactNode; onShowStore: (id: string) => void;
}) {
  const firstCafes = observation && stores ? cafesAlongRoute(stores, observation.route.points).slice(0, 2) : [];
  const otherCafes = stores?.filter(cafe => !firstCafes.some(item => item.cafe.id === cafe.id));
  return <>
    <h4>내 가게에 올 손님이 먼저 만날 카페를 확인해요</h4>
    <dl className="visit-facts">
      <div><dt>매물 반경 {VISIT_RENTAL_RADIUS}m에서 위치가 확인된 카페</dt><dd>{status ?? measure(stores?.length, '곳')}</dd></div>
    </dl>
    {walk}
    {firstCafes.length > 0 && <>
      <p><strong>{observation?.origin.name}에서 출발해 먼저 볼 카페</strong></p>
      <p className="muted small">매물 반경 {VISIT_RENTAL_RADIUS}m와 도보 경로 {VISIT_ROUTE_RADIUS}m 안에 있는 카페 중 출발점에서 매물 방향으로 먼저 지나는 순서예요. 실제로 보이는지 현장에서 확인해 보세요.</p>
      <ol className="visit-cafe-checks">{firstCafes.map(({ cafe }) => <CafeCheck key={cafe.id} cafe={cafe} onShowStore={onShowStore} />)}</ol>
    </>}
    {observation && stores && stores.length > 0 && firstCafes.length === 0 &&
      <p>이 도보 경로 가까이에는 반경 안에서 수집한 카페가 없어요. 아래 목록을 지도에서 보고 골목으로 들어가 확인해 보세요.</p>}
    {otherCafes && otherCafes.length > 0 && <details className="visit-cafe-list">
      <summary>{firstCafes.length ? '반경 안의 다른 카페' : '반경 안 카페 목록'} {measure(otherCafes.length, '곳')}</summary>
      <ul className="visit-cafe-checks">{otherCafes.map(cafe => <CafeCheck key={cafe.id} cafe={cafe} onShowStore={onShowStore} />)}</ul>
    </details>}
    {stores?.length === 0 ? <p>수집 자료에는 반경 안 카페가 0곳이에요. 매물로 걸어오는 길에 지도에 없는 카페가 있는지 살펴보세요.</p>
      : <p>먼저 마주치는 카페가 실제 영업 중인지 확인하고, 대표 음료 가격과 포장 또는 매장 이용 손님을 살펴보세요. 내가 열 카페와 가격대, 메뉴, 이용 방식이 비슷한 곳을 표시해 두면 다른 매물에서도 같은 기준으로 비교할 수 있어요.</p>}
  </>;
}

function VisitGuide({ concern, rank, detail, detailStatus, stores, storesStatus, area, quarter, market, marketPending,
  observation, walk, onShowStore }: {
  concern: Concern; rank: number; detail?: Detail; stores?: Store[]; area: Area; quarter: string;
  detailStatus?: string; storesStatus?: string;
  market?: Map<string, MarketArea>; marketPending: boolean; observation?: ObservationRoute;
  walk: ReactNode; onShowStore: (id: string) => void;
}) {
  return <section className="panel visit-guide">
    <h3><small>{rank}순위</small>{' '}{LABELS[concern]}</h3>
    {concern === 'sales' && <SalesEvidence detail={detail} area={area} quarter={quarter} status={detailStatus}
      market={market} marketPending={marketPending} />}
    {concern === 'demand' && <>
      <DemandEvidence detail={detail} area={area} quarter={quarter} status={detailStatus} />
      {walk}
    </>}
    {concern === 'competition' && <CompetitionEvidence stores={stores} status={storesStatus} observation={observation}
      walk={walk} onShowStore={onShowStore} />}
  </section>;
}

export function RentalVisit({ rental, areas, quarter, concerns, market, marketPending, onBack, onReport }: {
  rental: Rental | undefined; areas: Map<string, Area>; quarter: string; concerns: Concern[];
  market?: Map<string, MarketArea>; marketPending: boolean;
  onBack: () => void; onReport: (code: string) => void;
}) {
  const area = rental ? areas.get(rental.area_code) : undefined;
  const [data, setData] = useState<{ detail?: Detail; stores?: Store[]; detailFailed?: boolean; storesFailed?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  const [observation, setObservation] = useState<ObservationRoute>();
  const [selectedStore, setSelectedStore] = useState('');
  const walkConcern = concerns.find(concern => concern === 'demand' || concern === 'competition');
  const showNearbyStores = concerns.length > 0;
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
  const showStore = useCallback((id: string) => {
    setSelectedStore(id);
    document.getElementById('visit-context-map')?.scrollIntoView({ block: 'nearest' });
  }, []);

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
          area={area} quarter={quarter} market={market} marketPending={marketPending} observation={observation}
          walk={concern === walkConcern
            ? <VisitWalk rental={rental} onRoute={setObservation} competition={concern === 'competition'} />
            : concern !== 'sales' && !rental.is_demo && <p><button className="link" type="button"
              onClick={() => document.getElementById('visit-walk-title')?.scrollIntoView({ block: 'center' })}>
              답사 출발점과 도보 경로 보기
            </button></p>} onShowStore={showStore} />)}
      </div>
      <div className="visit-map-column">
        <div id="visit-context-map"><LocationMap area={area} rentals={rentals} stores={stores ?? EMPTY_STORES}
          radius={showNearbyStores ? VISIT_RENTAL_RADIUS : undefined}
          selectedRentalId={rental.id} selectedStoreId={selectedStore} hovered={null} onSelectRental={noop}
          onSelectStore={setSelectedStore} demo={rental.is_demo} walkOrigin={observation?.origin} walkRoute={observation?.route} /></div>
        {selected && <section className="panel visit-place-panel">
          <h2>{selected.name}</h2>
          {selected.address && <p className="muted small">{selected.address}</p>}
          <p className="muted small">{cafeBrand(selected)}</p>
          {selected.source_url && <a href={selected.source_url} target="_blank" rel="noreferrer">카페 정보 원문 ↗</a>}
        </section>}
      </div>
    </div>
  </div>;
}
