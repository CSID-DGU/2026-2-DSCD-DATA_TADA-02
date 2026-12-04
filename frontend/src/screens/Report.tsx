import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import { CompetitionChart, DemandCharts } from '../Charts';
import { AGE_OPTIONS, TIME_OPTIONS, type ConcernKey, type Profile } from '../concerns.mjs';
import ExplanationPanel from '../ExplanationPanel';
import { LocationCard, StoreCard } from '../LocationStores';
import { LocationMap, type LocationPoint } from '../Maps';
import { cautions, concernInsight, fieldChecklist, grade, type ScreenResult } from '../matching.mjs';
import SalesDetail from '../SalesDetail';
import { useDetailCommentary, type DetailTab } from '../useComparisonCommentary';
import type { AnnualOutlook, Area, Config, Detail, MarketArea, Rental, Store } from '../types';
import { concernShort, InsightRow, MatchBar, matchValue, quarterLabel, shownConcerns, wonRange, wonShort } from './shared';

type Section = 'sales' | 'competition' | 'customers' | 'rent';
const SECTION_OF: Record<ConcernKey, Section> = { sales: 'sales', outlook: 'sales', competition: 'competition', demand: 'customers', rent: 'rent' };
const SECTIONS: Section[] = ['sales', 'competition', 'customers', 'rent'];
const NO_STORES: Store[] = [];
const number = (value: number | null | undefined, digits = 0) => value == null ? '자료 없음' : value.toLocaleString('ko-KR', { maximumFractionDigits: digits });
const signed = (value: number | null | undefined) => value == null ? '비교 자료 없음' : `${value > 0 ? '+' : ''}${number(value, 1)}%`;
const listingMoney = (value: number | null) => value == null ? '미확보' : value % 10000 === 0 ? `${number(value / 10000)}만 원` : `${number(value)}원`;

function AnnualOutlookCard({ outlook }: { outlook: AnnualOutlook }) {
  const rows = [
    ['상권 카페 전체', outlook.last_year_sales_krw, outlook.sales_low_krw, outlook.sales_high_krw],
    ['카페 한 곳', outlook.last_year_average_sales_krw, outlook.average_low_krw, outlook.average_high_krw],
  ] as const;
  return <div className="panel annual-outlook">
    <h3>앞으로 1년 매출 범위 <small>{quarterLabel(outlook.start_quarter)}~{quarterLabel(outlook.end_quarter)} 합계</small></h3>
    <ul>{rows.map(([label, last, low, high]) => <li key={label}>
      <span>{label}</span>
      <strong>{wonRange(low, high)}</strong>
      <small>지난 1년 {wonShort(last)} 대비 {signed((low / last - 1) * 100)} ~ {signed((high / last - 1) * 100)}</small>
    </li>)}</ul>
    <p className="muted small">지난 1년 합계에 {outlook.group} 상권들의 과거 1년 변화 폭을 적용한 80% 범위예요.
      같은 방식으로 과거에 잡은 범위에 실제 1년 매출이 상권 전체 {number(outlook.coverage_pct)}%, 카페 한 곳 {number(outlook.average_coverage_pct)}% 들어왔어요.
      분기별 예측이 아니고 상권 평균이라 개별 가게 매출과 달라요.</p>
  </div>;
}

function ReportSection({ id, title, question, lead, children, ai }: {
  id: string; title: string; question: string; lead?: string[]; children: ReactNode; ai?: ReactNode;
}) {
  return <section className="report-section" id={id} aria-labelledby={`${id}-title`}>
    <div className="report-section-head">
      <p className="report-question">{question}</p>
      <h2 id={`${id}-title`}>{title}</h2>
      {lead?.map(text => <p className="report-lead" key={text}>{text}</p>)}
    </div>
    {children}
    {ai}
  </section>;
}

function RentSection({ detail, isDemo }: { detail: Detail; isDemo: boolean }) {
  const [view, setView] = useState<'rentals' | 'stores'>('rentals');
  const [listingId, setListingId] = useState(detail.rentals[0]?.id ?? '');
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [hovered, setHovered] = useState<LocationPoint | null>(null);
  const [radius, setRadius] = useState<100 | 300 | 500>(300);
  const [nearby, setNearby] = useState<{ key: string; items: Store[]; error?: string } | null>(null);
  const nearbyKey = listingId ? `${detail.area.code}:${listingId}:${radius}` : '';
  const nearbyResult = nearby?.key === nearbyKey ? nearby : null;
  const stores = listingId ? nearbyResult?.items ?? NO_STORES : detail.stores;
  const mapRentals = useMemo(() => view === 'stores' ? detail.rentals.filter(r => r.id === listingId) : detail.rentals, [view, detail.rentals, listingId]);
  const selectRental = useCallback((id: string) => setListingId(id), []);
  const selectStore = useCallback((id: string) => setSelectedStoreId(id), []);

  useEffect(() => {
    if (view !== 'stores' || !listingId) return;
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ listing_id: listingId, radius_m: String(radius), quarter: detail.meta.quarter });
    api<Store[]>(`/areas/${detail.area.code}/nearby-stores?${params}`, { signal: controller.signal })
      .then(items => { if (active) setNearby({ key: nearbyKey, items }); })
      .catch(err => { if (active && err.name !== 'AbortError') setNearby({ key: nearbyKey, items: [], error: err.message }); });
    return () => { active = false; controller.abort(); };
  }, [view, listingId, radius, nearbyKey, detail]);

  return <>
    <div className="segmented sub-tabs">
      <button type="button" className={view === 'rentals' ? 'active' : ''} onClick={() => setView('rentals')}>임대 매물 {detail.rentals.length}건</button>
      <button type="button" className={view === 'stores' ? 'active' : ''} onClick={() => setView('stores')}>주변 카페와 메뉴</button>
    </div>
    {view === 'stores' && detail.rentals.length > 0 && <div className="location-filter">
      <label>기준 위치<select value={listingId} onChange={e => setListingId(e.target.value)}>
        <option value="">상권 안의 카페 전체</option>
        {detail.rentals.map(r => <option key={r.id} value={r.id}>{[r.title, r.floor].filter(Boolean).join(' / ')}</option>)}
      </select></label>
      {listingId && <label>반경<select value={radius} onChange={e => setRadius(Number(e.target.value) as 100 | 300 | 500)}>{[100, 300, 500].map(r => <option key={r} value={r}>{r}m</option>)}</select></label>}
    </div>}
    <div className="location-layout">
      <div className="panel location-list">{view === 'rentals' ? <>
        {detail.rentals.map((r: Rental) => <LocationCard key={r.id} className="rental-item" id={r.id} title={r.title}
          selected={listingId === r.id} onSelect={() => setListingId(r.id)} onHover={h => setHovered(h ? { kind: 'rental', id: r.id } : null)}>
          <strong className="rent-price">월세 {listingMoney(r.monthly_rent_krw)}</strong>
          <p>보증금 {listingMoney(r.deposit_krw)} · {r.area_m2 == null ? '면적 미확보' : `${number(r.area_m2, 1)}㎡ (${number(r.area_m2 / 3.305785, 1)}평)`} · {r.floor || '층 미확보'}</p>
          {r.maintenance_fee_krw != null && <p>관리비 {listingMoney(r.maintenance_fee_krw)}</p>}
          <small>{[r.source_name, `확인일 ${r.observed_at.slice(0, 10)}`, r.is_transfer && '권리금 매물'].filter(Boolean).join(' · ')}</small>
          {r.source_url && <a href={r.source_url} target="_blank" rel="noopener noreferrer">광고 원문 보기</a>}
          {listingId === r.id && <button type="button" className="primary" onClick={() => setView('stores')}>이 매물 주변 카페 보기</button>}
        </LocationCard>)}
        {!detail.rentals.length && <p className="muted">이 상권에서 수집된 임대 매물이 없어요.</p>}
      </> : <>
        <h3>{listingId ? `반경 ${radius}m 안의 카페` : '상권 안의 카페'}{(!listingId || (nearbyResult && !nearbyResult.error)) && ` ${stores.length}곳`}</h3>
        {nearbyResult?.error && listingId ? <p role="alert">{nearbyResult.error}</p>
          : listingId && !nearbyResult ? <p role="status">주변 카페를 불러오는 중이에요.</p>
          : !stores.length ? <p className="muted">이 범위에서 수집된 카페가 없어요.</p>
          : stores.map(store => <StoreCard key={store.id} store={store} selected={store.id === selectedStoreId}
            onSelect={() => setSelectedStoreId(store.id)} onHover={h => setHovered(h ? { kind: 'store', id: store.id } : null)} />)}
      </>}</div>
      <LocationMap area={detail.area} rentals={mapRentals} stores={view === 'stores' ? stores : NO_STORES}
        selectedRentalId={listingId} selectedStoreId={selectedStoreId} hovered={hovered}
        radius={view === 'stores' && listingId ? radius : undefined}
        onSelectRental={selectRental} onSelectStore={selectStore} demo={isDemo} />
    </div>
    <p className="notice">{isDemo ? '개발용 가상 매물이에요.' : '공개 임대 광고를 수집한 시점의 조건이에요.'} 지금 계약할 수 있는 매물이라는 뜻은 아니며, 실제 조건은 원문과 중개사무소에서 확인하세요.</p>
  </>;
}

export default function Report({ area, result, market, profile, quarter, config, picked, onTogglePick, onBack, backLabel }: {
  area: Area; result: ScreenResult | undefined; market: MarketArea | undefined; profile: Profile; quarter: string; config: Config;
  picked: boolean; onTogglePick: () => void; onBack: () => void; backLabel: string;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [recent, setRecent] = useState(true);
  const [demandMetric, setDemandMetric] = useState<'transactions' | 'floating_population'>('transactions');
  const [aiRequested, setAiRequested] = useState(false);
  const [checked, setChecked] = useState<number[]>([]);
  const isDemo = config.data_mode === 'demo';
  const ai = useDetailCommentary({ active: aiRequested && config.llm_enabled, areaCode: area.code, quarter, accessToken: '', authRequired: config.llm_auth_required });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setDetail(null); setError(''); setChecked([]);
    api<Detail>(`/areas/${encodeURIComponent(area.code)}/analysis?quarter=${quarter}`, { signal: controller.signal })
      .then(value => { if (active) setDetail(value); })
      .catch(err => { if (active && err.name !== 'AbortError') setError(err.message); });
    return () => { active = false; controller.abort(); };
  }, [area.code, quarter, retry]);

  const concerns = shownConcerns(profile);
  const order = [...new Set([...profile.concerns.map(key => SECTION_OF[key]), ...SECTIONS])];
  const selectedSections = new Set(profile.concerns.map(key => SECTION_OF[key]));
  const goods = result ? concerns.filter(key => grade(result.scores[key]) === 'good') : [];
  const watch = result ? concerns.filter(key => grade(result.scores[key]) === 'caution') : [];
  const insight = (key: ConcernKey) => result ? concernInsight(key, result, profile, quarter).text : undefined;
  const aiPanel = (tab: DetailTab) => aiRequested && config.llm_enabled && <ExplanationPanel request={ai.requestFor(tab)} config={config}
    result={ai.entryFor(tab)?.result} error={ai.entryFor(tab)?.error} startedAt={ai.entryFor(tab)?.startedAt}
    requestNeedsAuth={ai.requestNeedsAuth} onRetry={() => ai.retry(tab)} />;
  const checklist = detail ? fieldChecklist(detail, result, profile) : [];

  const render = (section: Section) => {
    if (!detail) return null;
    const current = detail.current;
    if (section === 'sales') return <ReportSection key={section} id="report-sales" title="매출 흐름과 전망"
      question={'"매출이 충분히 나올까? 앞으로도 괜찮을까?"'} lead={[insight('sales'), insight('outlook')].filter((t): t is string => !!t)} ai={aiPanel('sales')}>
      {current ? <>
        <SalesDetail detail={detail} current={current} recent={recent} setRecent={setRecent} />
        {market?.annual_outlook && <AnnualOutlookCard outlook={market.annual_outlook} />}
      </> : <p className="panel">{detail.missing_reason}</p>}
    </ReportSection>;
    if (section === 'competition') return <ReportSection key={section} id="report-competition" title="경쟁 상황"
      question={'"경쟁 카페가 너무 많지 않을까?"'} lead={[insight('competition')].filter((t): t is string => !!t)}>
      {current ? <div className="panel">
        <div className="stat-tiles">
          <div><span>카페 수</span><strong>{number(current.store_count)}곳</strong><small>1년 전 대비 {signed(current.stores_yoy_pct)}</small></div>
          <div><span>상권 카페 매출</span><strong>{signed(current.sales_yoy_pct)}</strong><small>1년 전 같은 분기 대비</small></div>
          <div><span>이번 분기 개업 / 폐업</span><strong>{market?.opened_store_count == null ? '자료 없음' : `${market.opened_store_count} / ${market.closed_store_count}곳`}</strong><small>{quarterLabel(quarter)}</small></div>
          <div><span>프랜차이즈 비중</span><strong>{market?.franchise_store_count == null || !current.store_count ? '자료 없음' : `${number(market.franchise_store_count / current.store_count * 100)}%`}</strong><small>카페 {number(current.store_count)}곳 중 {number(market?.franchise_store_count)}곳</small></div>
        </div>
        <CompetitionChart detail={detail} />
        <p className="muted small">카페 수가 매출보다 빠르게 늘면 한 곳당 몫이 줄어요. 막대(카페 수)와 선(매출)의 방향을 함께 보세요.</p>
      </div> : <p className="panel">{detail.missing_reason}</p>}
    </ReportSection>;
    if (section === 'customers') {
      const distribution = detail.demand[demandMetric];
      const highlight = {
        age: profile.ages.map(i => AGE_OPTIONS[i]),
        time: profile.times.map(i => `${TIME_OPTIONS.find(o => o.index === i)?.range}`),
        weekday: profile.days === 'weekday' ? [...'월화수목금'] : profile.days === 'weekend' ? ['토', '일'] : [],
      };
      return <ReportSection key={section} id="report-customers" title="손님과 시간대"
        question={'"손님이 꾸준히 있을까? 누가, 언제 올까?"'} lead={[insight('demand')].filter((t): t is string => !!t)}
        ai={aiPanel(demandMetric === 'transactions' ? 'transactions' : 'floating_population')}>
        <div className="segmented sub-tabs">
          <button type="button" className={demandMetric === 'transactions' ? 'active' : ''} onClick={() => setDemandMetric('transactions')}>카페 결제</button>
          <button type="button" className={demandMetric === 'floating_population' ? 'active' : ''} onClick={() => setDemandMetric('floating_population')}>유동인구</button>
        </div>
        {distribution ? <DemandCharts distribution={distribution} highlight={highlight} /> : <p className="panel">이 상권은 해당 분포 자료가 없어요.</p>}
        <p className="notice">결제 건수는 손님 수와 달라요. 유동인구는 지나가는 사람 수로, 카페에서 산 사람 수가 아니에요.</p>
      </ReportSection>;
    }
    return <ReportSection key={section} id="report-rent" title="임대료와 주변 카페"
      question={'"임대료를 감당할 수 있을까? 주변 카페는 어떤가?"'} lead={[insight('rent')].filter((t): t is string => !!t)} ai={aiPanel('rentals')}>
      <RentSection detail={detail} isDemo={isDemo} />
    </ReportSection>;
  };

  return <div className="report">
    <header className="report-head">
      <button type="button" className="link" onClick={onBack}>← {backLabel}</button>
      <div className="report-title">
        <div><h1>{area.name}</h1><p className="muted">{area.district} · {area.administrative_dong} · {area.category} · {quarterLabel(quarter)} 기준</p></div>
        <button type="button" aria-pressed={picked} onClick={onTogglePick}>{picked ? '비교함에서 빼기' : '비교함에 담기'}</button>
      </div>
    </header>

    <section className="panel verdict" aria-labelledby="verdict-title">
      <div className="verdict-head">
        <h2 id="verdict-title">{profile.concerns.length ? '내 고민 기준으로 보면' : '이 상권 한눈에 보기'}</h2>
        {matchValue(result, profile) != null && <MatchBar value={matchValue(result, profile)!} />}
      </div>
      {result ? <>
        {(goods.length > 0 || watch.length > 0) && <p className="verdict-summary">
          {goods.length > 0 && <span className="pill good">좋은 편: {goods.map(concernShort).join('·')}</span>}
          {watch.length > 0 && <span className="pill caution">주의: {watch.map(concernShort).join('·')}</span>}
        </p>}
        <ul className="insights">{concerns.map((key, i) => <InsightRow key={key} concern={key} result={result} profile={profile} quarter={quarter}
          rank={profile.concerns.length ? i + 1 : undefined} />)}</ul>
        {cautions(result, profile).map(text => <p className="caution" key={text}>{text}</p>)}
      </> : <p>카페가 3곳 미만이거나 이번 분기 카페 통계가 없어 서울 상권과 비교하지 않았어요. 아래 자료는 그대로 확인할 수 있어요.</p>}
      <nav className="verdict-nav" aria-label="리포트 목차">{order.map(section => <a key={section} href={`#report-${section}`}
        onClick={event => { event.preventDefault(); document.getElementById(`report-${section}`)?.scrollIntoView({ behavior: 'smooth' }); }}
        className={selectedSections.has(section) ? 'mine' : ''}>
        {{ sales: '매출·전망', competition: '경쟁', customers: '손님', rent: '임대료·주변' }[section]}</a>)}
        <a href="#report-checklist" onClick={event => { event.preventDefault(); document.getElementById('report-checklist')?.scrollIntoView({ behavior: 'smooth' }); }}>현장 체크리스트</a>
      </nav>
      {config.llm_enabled && !aiRequested && <button type="button" className="ai-request" onClick={() => setAiRequested(true)}>섹션마다 AI 해설 함께 보기 <small>처음 생성은 10~20초 걸려요</small></button>}
    </section>

    {error && <div role="alert" className="notice alert">{error} <button type="button" onClick={() => setRetry(v => v + 1)}>다시 시도</button></div>}
    {!detail && !error && <p role="status" className="panel loading"><span className="dot-loader" aria-hidden="true"><i /><i /><i /></span>상권 자료를 불러오고 있어요.</p>}
    {detail && <>
      {order.map(render)}
      <section className="panel checklist" id="report-checklist" aria-labelledby="checklist-title">
        <h2 id="checklist-title">현장 방문 전 체크리스트</h2>
        <p className="muted">데이터로 확인한 내용을 바탕으로, 직접 가서 확인할 것을 정리했어요.</p>
        <ul>{checklist.map((text, i) => <li key={text}><label>
          <input type="checkbox" checked={checked.includes(i)} onChange={() => setChecked(checked.includes(i) ? checked.filter(v => v !== i) : [...checked, i])} />
          <span>{text}</span></label></li>)}</ul>
      </section>
    </>}
  </div>;
}
