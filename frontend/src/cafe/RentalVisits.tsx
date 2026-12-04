import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { CONCERNS, METRICS, measure, metricValue, money, percent, quarterLabel, usableMonthlyRent, type Concern } from '../cafeMetrics';
import { MenuList } from '../LocationStores';
import { LocationMap } from '../Maps';
import type { Area, Bin, Detail, MarketArea, Rental, Store } from '../types';
import { byVisitPriority, mostCommon, visitMetrics } from './visitMetrics';
import { VisitWalk, type WalkOrigin, type WalkRoute } from './VisitWalk';

const RADIUS = 300;
const LABELS = { sales: '매출', demand: '손님', competition: '점포 수' } as const;
const BASES = { sales: '상권 / 카페 한 곳 월평균 매출', demand: '상권 / 카페 한 곳 하루 평균 결제', competition: '매물 반경 300m / 수집된 카페' } as const;
const EMPTY_STORES: Store[] = [];
const noop = () => {};
const listingRent = (rent: number | null) => usableMonthlyRent(rent) ? money(rent) : '확인 필요';

function nearby(rental: Rental, quarter: string, signal: AbortSignal) {
  const query = new URLSearchParams({ listing_id: rental.id, radius_m: String(RADIUS), quarter });
  return api<Store[]>(`/areas/${encodeURIComponent(rental.area_code)}/nearby-stores?${query}`, { signal });
}

type VisitFilters = { sales: string; demand: string };

export function RentalVisits({ rentals, areas, market, marketPending, quarter, concerns, onConcerns, filters, onFilters, onOpen, onRemove, onBack }: {
  rentals: Rental[]; areas: Map<string, Area>; market: Map<string, MarketArea>; quarter: string; concerns: Concern[];
  marketPending: boolean;
  filters: VisitFilters; onFilters: (filters: VisitFilters) => void; onConcerns: (concerns: Concern[]) => void;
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
    if (marketPending || (!filters.sales && !filters.demand)) return true;
    const row = market.get(rental.area_code);
    const { sales, demand } = visitMetrics(row, quarter, undefined);
    return (filters.sales === '' || sales != null && sales >= Number(filters.sales))
      && (filters.demand === '' || demand != null && demand >= Number(filters.demand));
  }), [filters, market, marketPending, quarter, rentals]);
  const sortedRows = visibleRentals.map(rental => {
    const count = counts[rental.id];
    return { rental, count, metrics: visitMetrics(market.get(rental.area_code), quarter, typeof count === 'number' ? count : undefined) };
  }).sort((a, b) => byVisitPriority(a.metrics, b.metrics, concerns));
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
        <div><h2>고민 순서</h2>
          <div className="visit-priorities" role="group" aria-label="매물 비교 우선순위">
            {CONCERNS.map(concern => {
              const index = concerns.indexOf(concern);
              return <button key={concern} aria-pressed={index >= 0}
                onClick={() => onConcerns(index < 0 ? [...concerns, concern] : concerns.filter(value => value !== concern))}>
                {index >= 0 && <b>{index + 1}순위 </b>}{LABELS[concern]}
              </button>;
            })}
          </div>
          <p className="muted small">{concerns.length ? '같은 값이면 다음 순위로 비교해요.' : '중요한 순서대로 누르면 후보 순서가 바뀌어요.'}</p>
        </div>
        <div><h2>최소 조건 <span className="muted small">선택</span></h2>
          <div className="visit-filters">
            <label>월평균 매출 (만 원)<input type="number" min="0" step="any" disabled={marketPending} placeholder="제한 없음"
              value={filters.sales} onChange={event => onFilters({ ...filters, sales: event.target.value })} /></label>
            <label>하루 평균 결제 (건)<input type="number" min="0" step="any" disabled={marketPending} placeholder="제한 없음"
              value={filters.demand} onChange={event => onFilters({ ...filters, demand: event.target.value })} /></label>
            {(filters.sales || filters.demand) && <button className="link" onClick={() => onFilters({ sales: '', demand: '' })}>조건 지우기</button>}
          </div>
        </div>
      </section>
      <div className="visit-list-heading"><h2>매물 {visibleRentals.length}건</h2><p className="muted small">매출과 결제는 {quarterLabel(quarter)} 상권 통계예요.</p></div>
      {!visibleRentals.length ? <p className="panel visit-empty">최소 조건에 맞는 매물이 없어요. 기준을 낮추거나 조건을 지워 보세요.</p>
        : <div className="visit-layout visit-layout-list">
          <ol className="visit-list" aria-label="비교한 매물 목록">{sortedRows.map(({ rental, count, metrics }) => <li key={rental.id}
            id={`visit-row-${rental.id}`} className={`panel visit-row${selected === rental.id ? ' visit-row-selected' : ''}`}>
            <header>
              <div><p className="visit-area">{areas.get(rental.area_code)?.name ?? '상권 정보 없음'}</p><h3>{rental.title}</h3></div>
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

function VisitGuide({ concern, rank, detail, stores, rental, area, quarter, origin }: {
  concern: Concern; rank: number; detail?: Detail; stores?: Store[]; rental: Rental; area: Area; quarter: string; origin?: WalkOrigin;
}) {
  const current = detail?.current;
  const tx = detail?.demand.transactions;
  const hasPrices = stores?.filter(store => store.menu.some(item => item.price_krw != null)).length;
  return <section className="panel visit-guide">
    <h3>{rank > 0 && <><small>{rank}순위</small>{' '}</>}{LABELS[concern]}</h3>
    {concern === 'sales' && <>
      <h4>주변 카페의 가격과 손님이 머무는 시간을 살펴봐요</h4>
      <dl className="visit-facts">
        <div><dt>상권 카페 한 곳 월평균 매출</dt><dd>{measure(metricValue('sales', current, quarter), '만 원')}</dd></div>
        <div><dt>전년 같은 분기 대비</dt><dd>{percent(current?.average_sales_yoy_pct)}</dd></div>
        <div><dt>이 매물의 월세</dt><dd>{listingRent(rental.monthly_rent_krw)}</dd></div>
      </dl>
      <p>비슷한 메뉴를 파는 카페를 찾아 음료 가격, 테이크아웃 비중, 좌석이 차는 시간대를 살펴보세요.
        {hasPrices ? ` 반경 300m 카페 중 매장 메뉴 가격이 확인된 곳은 ${hasPrices}곳이에요.` : ' 메뉴 가격은 방문할 카페에서 직접 확인할 수 있어요.'}</p>
    </>}
    {concern === 'demand' && <>
      <h4>사람들이 매물 앞까지 오는 길을 걸어 봐요</h4>
      <p className="muted small">{area.name} 상권 카페의 {quarterLabel(quarter)} 결제 분포에서 각 항목별 비중이 가장 높은 구간이에요.</p>
      <dl className="visit-facts">
        <div><dt>카페 한 곳 하루 평균 결제</dt><dd>{measure(metricValue('demand', current, quarter), '건')}</dd></div>
        <Peak label="요일별" bins={tx?.weekday} /><Peak label="시간대별" bins={tx?.time} /><Peak label="연령대별" bins={tx?.age} />
      </dl>
      <p>{origin ? `${origin.name}에서 매물까지 걸으며` : '매물 앞과 연결된 길을 걸으며'} 사람들이 매물 앞을 지나는지, 어느 쪽 카페에 들어가는지 살펴보세요.
        요일, 시간대, 연령대는 각각 집계된 값이에요.</p>
    </>}
    {concern === 'competition' && <>
      <h4>반경 300m에서 내 카페와 손님이 겹칠 곳을 찾아요</h4>
      <dl className="visit-facts">
        <div><dt>위치가 수집된 카페</dt><dd>{measure(stores?.length, '곳')}</dd></div>
        <div><dt>브랜드가 확인된 카페</dt><dd>{measure(stores?.filter(store => !!store.brand).length, '곳')}</dd></div>
      </dl>
      <p>{stores?.length === 0 ? '수집된 카페가 0곳이에요. 실제 영업 여부와 최근 개업한 카페를 답사하면서 확인해 보세요.'
        : '지도에서 큰길과 골목의 카페를 찾아보고, 메뉴와 가격대, 방문하는 손님이 내 카페 구상과 겹치는지 살펴보세요.'}</p>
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
  const rentals = useMemo(() => rental ? [rental] : [], [rental]);
  const order = [...concerns, ...CONCERNS.filter(concern => !concerns.includes(concern))];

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

  if (!rental || !area) return <section className="panel visit-empty">
    <h1>답사 후보에서 매물을 찾을 수 없어요</h1><button onClick={onBack}>답사 후보 돌아가기</button>
  </section>;

  const selected = data.stores?.find(store => store.id === selectedStore);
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
        {order.map(concern => <VisitGuide key={concern} concern={concern} rank={concerns.indexOf(concern) + 1}
          detail={data.detail} stores={data.stores} area={area} rental={rental} quarter={quarter} origin={origin} />)}
      </div>
      <div className="visit-map-column">
        <VisitWalk rental={rental} onOrigin={setOrigin} onRoute={setRoute} />
        <LocationMap area={area} rentals={rentals} stores={data.stores ?? EMPTY_STORES} radius={RADIUS}
          selectedRentalId={rental.id} selectedStoreId={selectedStore} hovered={null} onSelectRental={noop}
          onSelectStore={setSelectedStore} demo={rental.is_demo} walkOrigin={origin} walkRoute={route} />
        {!!data.stores?.length && <section className="panel visit-nearby">
          <h2>반경 300m 카페 {data.stores.length}곳</h2>
          <label>카페 고르기 <select value={selectedStore} onChange={event => setSelectedStore(event.target.value)}>
            <option value="">카페를 선택하세요</option>
            {data.stores.map(store => <option key={store.id} value={store.id}>{store.name} / {measure(store.distance_m, 'm')}</option>)}
          </select></label>
          {selected && <div className="visit-store">
            <p>{selected.brand ? `확인된 브랜드 ${selected.brand}` : '브랜드 자료 없음'}{selected.address && ` / ${selected.address}`}</p>
            {selected.menu.length ? <MenuList items={selected.menu} />
              : <p className="muted small">이 매장의 메뉴 자료가 없어요.</p>}
            {selected.source_url && <a href={selected.source_url} target="_blank" rel="noreferrer">카페 정보 원문 ↗</a>}
          </div>}
        </section>}
      </div>
    </div>
  </div>;
}
