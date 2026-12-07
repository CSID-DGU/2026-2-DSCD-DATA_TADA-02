import { useEffect, useMemo, useState } from 'react';
import AnalysisIcon from './AnalysisIcon';
import { api } from './api';
import CandidatePicker from './cafe/CandidatePicker';
import CafeComparison, { type ReportSection } from './cafe/CafeComparison';
import CafeReport from './cafe/CafeReport';
import { RentalVisits, RentalVisit } from './cafe/RentalVisits';
import { readSavedRentals, writeSavedRentals, type VisitBudget } from './cafe/visitMetrics';
import SelectionProgress from './cafe/SelectionProgress';
import { CONCERNS, METRICS, measure, metricValue, quarterLabel, type Concern } from './cafeMetrics';
import { MAX_CANDIDATES, toggleCandidate } from './selection.mjs';
import type { Area, Config, MarketArea, MarketOverview, Rental } from './types';

const FALLBACK_QUARTER = '2026Q2';
const NO_RENTALS: Rental[] = [];
const DEFAULT_VISIT_BUDGET: VisitBudget = { rent: null, deposit: null };
const VIEWS = ['start', 'concerns', 'pick', 'compare', 'report', 'visits', 'visit'] as const;
const SECTIONS: ReportSection[] = ['overview', ...CONCERNS, 'rent'];
type View = typeof VIEWS[number];
type Route = { view: View; concerns: Concern[]; picks: string[]; code: string; section: ReportSection; rental: string };

const contains = <T extends string>(values: readonly T[], input: string): input is T =>
  values.some(value => value === input);

function readRoute(): Route {
  const params = new URLSearchParams(location.hash.slice(1));
  const requested = params.get('v') ?? '';
  const view = requested === 'diagnose' ? 'concerns' : requested === 'results' ? 'pick' : requested;
  const section = params.get('section') ?? '';
  const concerns = (params.get('c') ?? '').split(',').filter(item => contains(CONCERNS, item)) as Concern[];
  return {
    view: contains(VIEWS, view) ? view : 'start',
    concerns: [...new Set(concerns)],
    picks: [...new Set((params.get('pick') ?? '').split(',').filter(Boolean))].slice(0, MAX_CANDIDATES),
    code: params.get('area') ?? '',
    section: section === 'checklist' ? 'rent' : contains(SECTIONS, section) ? section : 'overview',
    rental: params.get('rental') ?? '',
  };
}

function Start({ quarter, count, onStart }: { quarter: string; count: number; onStart: () => void }) {
  const steps = [
    ['어디가 나아?', '내가 고른 고민부터 후보의 실제 수치를 비교해요.'],
    ['서울 안에서 어디쯤이야?', '매출, 손님, 카페 수의 서울 내 위치와 최근 1년 흐름을 보여 드려요.'],
    ['임대료는 얼마야?', '후보별 1층 매물의 10평당 월세, 보증금, 매물 수를 살펴봐요.'],
    ['한 곳씩 자세히 보면?', '상권별 상세 분석에서 고민 순서대로 지표와 향후 두 분기 매출 예측을 보여 드려요.'],
    ['직접 가 볼 매물은?', '여러 상권에서 매물을 담고, 답사 후보에서 비교해요.'],
  ];
  return <div className="start">
    <section className="hero">
      <p className="eyebrow">서울 카페 상권 비교</p>
      <h1>생각해 둔 카페 상권을<br />한눈에 비교해요</h1>
      <p className="lead"><strong>가장 큰 고민</strong>부터 고르고, 후보 상권 <strong>2~5곳</strong>을 골라 주세요.<br />
        서울 안 위치와 추세를 비교하고, 직접 가 볼 매물을 담아요.</p>
      <div className="hero-actions"><button className="primary big" onClick={onStart}>고민부터 고르기</button>
        <span className="muted">서울 상권 {measure(count, '곳')} / {quarterLabel(quarter)}</span></div>
    </section>
    <section className="start-steps"><h2>이렇게 비교해요</h2><ol>{steps.map(([title, copy], index) =>
      <li key={title}><b aria-hidden="true">{index + 1}</b><strong>{title}</strong><span>{copy}</span></li>)}</ol></section>
    <div className="start-caution" role="note"><strong>꼭 읽어 주세요</strong>
      <p>상권 평균은 내 가게의 매출과 다를 수 있어요. 공개 자료를 바탕으로 후보를 좁히고 실제 입지는 현장에서 확인해 주세요.</p>
      <p>서울시가 공개한 <b>{quarterLabel(quarter)} 자료</b>를 사용해 현재 상황과 차이가 있을 수 있어요.</p>
    </div>
  </div>;
}

function Concerns({ values, onChange, onBack, onNext }: {
  values: Concern[]; onChange: (values: Concern[]) => void; onBack: () => void; onNext: () => void;
}) {
  return <div className="flow diagnose">
    <SelectionProgress step={1} />
    <h1>카페를 열 곳을 고를 때 무엇이 가장 중요하세요?</h1>
    <p className="muted">가장 중요한 고민부터 눌러 주세요. 한 가지만 골라도 돼요.</p>
    <div className="concern-grid">{CONCERNS.map(metric => {
      const index = values.indexOf(metric);
      return <button key={metric} className="concern-card" aria-pressed={index >= 0}
        onClick={() => onChange(index >= 0 ? values.filter(value => value !== metric) : [...values, metric])}>
        <span className="concern-order" aria-hidden="true">{index >= 0 ? index + 1 : ''}</span>
        <strong>{METRICS[metric].title}</strong><span>{METRICS[metric].description}</span>
      </button>;
    })}</div>
    {values.length > 0 && <p className="order-note">비교 순서 / {values.map(metric => METRICS[metric].label).join(' → ')}
      {' '}<button className="link" onClick={() => onChange([])}>다시 고르기</button></p>}
    <div className="diagnose-nav"><button onClick={onBack}>이전</button>
      <button className="primary" disabled={!values.length} onClick={onNext}>후보 상권 고르기</button></div>
  </div>;
}

export default function App() {
  const [route, setRoute] = useState(readRoute);
  const [catalog, setCatalog] = useState<{ config: Config; items: Area[] }>();
  const [market, setMarket] = useState<MarketOverview>();
  const [error, setError] = useState('');
  const [marketError, setMarketError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [marketAttempt, setMarketAttempt] = useState(0);
  const [notice, setNotice] = useState('');
  const [savedByMode, setSavedByMode] = useState(readSavedRentals);
  const [visitBudget, setVisitBudget] = useState(DEFAULT_VISIT_BUDGET);
  const dataMode = catalog?.config.data_mode ?? '';

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([api<Config>('/config', options), api<{ items: Area[] }>('/areas', options)])
      .then(([config, areas]) => setCatalog({ config, items: areas.items }))
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [attempt]);

  const quarter = catalog?.config.quarters[0] ?? FALLBACK_QUARTER;

  useEffect(() => {
    if (!catalog) return;
    const controller = new AbortController();
    api<MarketOverview>(`/market/overview?quarter=${encodeURIComponent(quarter)}`, { signal: controller.signal })
      .then(setMarket).catch(err => { if (!controller.signal.aborted) setMarketError(err.message); });
    return () => controller.abort();
  }, [catalog, quarter, marketAttempt]);

  useEffect(() => {
    const sync = () => { setRoute(readRoute()); setNotice(''); };
    addEventListener('hashchange', sync);
    addEventListener('popstate', sync);
    return () => { removeEventListener('hashchange', sync); removeEventListener('popstate', sync); };
  }, []);

  const byArea = useMemo(() => new Map(catalog?.items.map(area => [area.code, area])), [catalog]);
  const marketByCode = useMemo(() => new Map<string, MarketArea>(market?.items.map(item => [item.area_code, item])), [market]);
  const city = useMemo(() => Object.fromEntries(CONCERNS.map(metric => [metric,
    [...marketByCode.values()].flatMap(row => {
      const value = metricValue(metric, row, quarter);
      return value == null ? [] : [value];
    }),
  ])) as Record<Concern, number[]>, [marketByCode, quarter]);
  const picks = route.picks.filter(code => byArea.has(code));
  const selected = picks.map(code => byArea.get(code)!);
  const reportArea = byArea.get(route.code);
  let view = route.view;
  if (view === 'compare' && picks.length < 2) view = 'pick';
  if ((view === 'pick' || view === 'compare') && !route.concerns.length) view = 'concerns';

  const isReportRoute = view === 'report' || view === 'visits' || view === 'visit';
  const visitAreas = isReportRoute && reportArea && !picks.includes(reportArea.code) ? [reportArea.code] : picks;
  const visitScope = [...visitAreas].sort().join(',');
  const hasVisitScope = view === 'pick' || visitAreas.length > 0;
  const saved = savedByMode[dataMode];
  const isCurrentVisitScope = saved?.scope === visitScope;
  const savedRentals = useMemo(() => {
    if (!saved || saved.scope !== visitScope) return NO_RENTALS;
    const areaCodes = visitScope.split(',');
    return saved.rentals.filter(rental => areaCodes.includes(rental.area_code));
  }, [saved, visitScope]);

  useEffect(() => {
    if (!dataMode || !hasVisitScope || isCurrentVisitScope) return;
    const next = { ...savedByMode, [dataMode]: { scope: visitScope, rentals: NO_RENTALS } };
    setSavedByMode(next);
    setVisitBudget(DEFAULT_VISIT_BUDGET);
    writeSavedRentals(next);
  }, [dataMode, hasVisitScope, isCurrentVisitScope, savedByMode, visitScope]);

  function go(changes: Partial<Route>, replace = false) {
    const next = { ...route, picks, ...changes };
    const params = new URLSearchParams({ v: next.view });
    if (next.concerns.length) params.set('c', next.concerns.join(','));
    if (next.picks.length) params.set('pick', next.picks.join(','));
    if (next.view === 'report') {
      params.set('area', next.code);
      params.set('section', next.section);
    }
    if ((next.view === 'visits' || next.view === 'visit') && next.code) params.set('area', next.code);
    if (next.view === 'visit') params.set('rental', next.rental);
    if (replace) history.replaceState(null, '', `#${params}`);
    else {
      history.pushState(null, '', `#${params}`);
      window.scrollTo(0, 0);
    }
    setRoute(next);
    setNotice('');
  }

  function toggle(code: string) {
    try {
      const next = toggleCandidate(picks, code);
      go({ picks: next, view: view === 'compare' && next.length < 2 ? 'pick' : view }, true);
    } catch (err) { setNotice((err as Error).message); }
  }

  function toggleRental(rental: Rental) {
    const exists = savedRentals.some(item => item.id === rental.id);
    const next = { ...savedByMode, [dataMode]: { scope: visitScope, rentals: exists
      ? savedRentals.filter(item => item.id !== rental.id) : [...savedRentals, rental] } };
    setSavedByMode(next);
    if (!writeSavedRentals(next)) setNotice('브라우저 저장소에 접근할 수 없어 이번 탭에서만 답사 후보를 유지해요.');
  }

  if (!catalog) return <main className="startup">
    <h1>카페 상권 비교</h1>
    {error ? <><p role="alert">{error}</p><button className="primary" onClick={() => { setError(''); setAttempt(n => n + 1); }}>다시 시도</button></>
      : <p role="status" className="loading">서울 상권 자료를 불러오고 있어요.</p>}
  </main>;

  const aiEnabled = catalog.config.llm_enabled && !catalog.config.llm_auth_required;

  return <>
    <a className="skip-link" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus(); }}>본문으로</a>
    <header className="topbar"><div className="topbar-inner">
      <button className="brand" onClick={() => go({ view: 'start' })}><AnalysisIcon name="pin" />카페 상권 비교 <small>DATA TADA</small></button>
      <span className="topbar-meta">{catalog.config.data_mode === 'demo' ? '개발용 가상 자료' : `${quarterLabel(quarter)} 서울시 상권 통계`}</span>
    </div></header>
    <main id="main" className="page" tabIndex={-1}>
      {notice && <div className="notice toast" role="alert">{notice}<button className="link" onClick={() => setNotice('')}>닫기</button></div>}
      {marketError && view !== 'start' && view !== 'concerns' && <p className="notice alert" role="alert">서울 분포와 점포 부가 자료를 불러오지 못했어요.
        <button onClick={() => { setMarketError(''); setMarketAttempt(n => n + 1); }}>다시 시도</button></p>}
      {view === 'start' && <Start quarter={quarter} count={byArea.size} onStart={() => go({ view: 'concerns' })} />}
      {view === 'concerns' && <Concerns values={route.concerns} onChange={values => go({ concerns: values, view: 'concerns' }, true)}
        onBack={() => go({ view: 'start' })} onNext={() => go({ view: 'pick' })} />}
      {view === 'pick' && <CandidatePicker areas={byArea} market={marketByCode} picks={picks} onToggle={toggle}
        onBack={() => go({ view: 'concerns' })} onNext={() => go({ view: 'compare' })} />}
      {view === 'compare' && <CafeComparison key={route.concerns.join(',')} areas={selected} concerns={route.concerns} market={marketByCode}
        city={city} quarter={quarter} aiEnabled={aiEnabled} onPick={() => go({ view: 'pick' })} onConcerns={() => go({ view: 'concerns' })}
        onReport={(code, section) => go({ view: 'report', code, section })} />}
      {view === 'report' && (reportArea
        ? <CafeReport key={reportArea.code} area={reportArea} areas={selected} openSection={route.section} concerns={route.concerns}
            quarter={quarter} market={marketByCode.get(reportArea.code)} city={city} aiEnabled={aiEnabled}
            onBack={() => go({ view: picks.length >= 2 ? 'compare' : 'pick' })}
            onSwitch={code => go({ code }, true)} onSection={section => go({ section }, true)}
            savedRentals={savedRentals} onToggleRental={toggleRental} onVisits={() => go({ view: 'visits' })} />
        : <div className="panel empty"><h2>상권을 찾을 수 없어요</h2><button onClick={() => go({ view: 'pick' })}>후보 고르기</button></div>)}
      {view === 'visits' && <RentalVisits key={visitScope} rentals={savedRentals} areas={byArea} market={marketByCode} quarter={quarter}
        concerns={route.concerns} onRemove={toggleRental}
        budget={isCurrentVisitScope ? visitBudget : DEFAULT_VISIT_BUDGET} onBudget={setVisitBudget} marketPending={!market && !marketError}
        onOpen={rental => go({ view: 'visit', rental: rental.id })}
        onBack={() => go(reportArea ? { view: 'report', section: 'rent' } : { view: 'pick' })} />}
      {view === 'visit' && <RentalVisit key={`${visitScope}:${route.rental}:${route.concerns.join(',')}`} rental={savedRentals.find(rental => rental.id === route.rental)}
        areas={byArea} quarter={quarter} concerns={route.concerns}
        market={market?.meta.quarter === quarter ? marketByCode : undefined} marketPending={!market && !marketError}
        onBack={() => go({ view: 'visits' })}
        onReport={code => go({ view: 'report', code, section: 'rent' })} />}
    </main>
    <footer className="site-footer">서울시 상권분석서비스 {quarterLabel(quarter)} 통계, 팀 기준 매출 예측, 수집한 공개 임대 광고와 카페 자료</footer>
  </>;
}
