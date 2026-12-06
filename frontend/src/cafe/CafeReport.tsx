import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { CompetitionChart } from '../Charts';
import {
  CONCERNS, METRICS, cityPosition, daysInQuarter, measure, metricValue, offsetQuarter, percent, percentChange, quarterLabel, salesTimeline,
  type Concern,
} from '../cafeMetrics';
import type { Area, Bin, Detail, MarketArea, Rental } from '../types';
import { CafeDemandCharts, CafeSalesChart } from './CafeDetailCharts';
import type { ReportSection } from './CafeComparison';
import CafeLocations from './CafeLocations';
import CafeOverview, { focusOverviewTarget, type OverviewTarget } from './CafeOverview';

const SECTION_NAMES: Record<ReportSection, string> = {
  overview: '종합해설', sales: '매출과 전망', demand: '손님', competition: '점포 수', rent: '임대료와 주변',
};
const QUESTIONS: Record<ReportSection, string> = {
  overview: '상권의 전체적인 상황은 어떨까?', sales: METRICS.sales.title, demand: METRICS.demand.title,
  competition: METRICS.competition.title, rent: '임대료를 감당할 수 있을까?',
};

function Stats({ items }: { items: [label: string, value: ReactNode, caption?: string][] }) {
  return <div className="stat-tiles">{items.map(([label, value, caption]) =>
    <div key={label}><span>{label}</span><strong>{value}</strong>{caption && <small>{caption}</small>}</div>)}</div>;
}

const strongest = (bins: Bin[] | undefined) => bins?.filter(bin => bin.value != null)
  .sort((a, b) => b.value! - a.value!)[0]?.label;

function Demand({ detail, city }: { detail: Detail; city: number[] }) {
  const [mode, setMode] = useState<'transactions' | 'floating_population'>(
    !detail.demand.transactions && detail.demand.floating_population ? 'floating_population' : 'transactions',
  );
  const tx = detail.demand.transactions;
  const pop = detail.demand.floating_population;
  const days = daysInQuarter(detail.meta.quarter);
  const bins = detail.demand[mode];
  const daily = metricValue('demand', detail.current, detail.meta.quarter);
  const peak = (weekday: Bin[] | undefined, time: Bin[] | undefined) =>
    [strongest(weekday), strongest(time)].filter(Boolean).join(' / ') || '자료 없음';

  return <>
    <Stats items={[
      ['카페 한 곳 하루 결제', measure(daily, '건'), daily == null ? undefined : '서울 ' + cityPosition(daily, city)],
      ['결제가 많은 요일과 시간', peak(tx?.weekday, tx?.time)],
      ['하루 유동인구', measure(pop?.total == null ? null : pop.total / days, '명')],
      ['유동인구가 많은 요일과 시간', peak(pop?.weekday, pop?.time)],
    ]} />
    <div id="chart-demand" className="cafe-evidence-target" role="group" aria-label="손님 분포" tabIndex={-1}>
      <div className="segmented sub-tabs" role="group" aria-label="손님 분포 지표">
        <button className={mode === 'transactions' ? 'active' : ''} aria-pressed={mode === 'transactions'} onClick={() => setMode('transactions')}>거래 건수</button>
        <button className={mode === 'floating_population' ? 'active' : ''} aria-pressed={mode === 'floating_population'} onClick={() => setMode('floating_population')}>유동인구</button>
      </div>
      {bins ? <CafeDemandCharts distribution={bins} unit={mode === 'floating_population' ? '명' : bins.unit} />
        : <p className="notice">선택한 분기에 해당 분포 자료가 없어요.</p>}
    </div>
    <p className="report-data-note">한 사람이 여러 번 결제할 수 있어요. 유동인구는 상권을 지나가는 규모를 보여주는 서울시 통계예요.</p>
  </>;
}

function Sales({ detail, city, market }: { detail: Detail; city: number[]; market: MarketArea | undefined }) {
  const [all, setAll] = useState(false);
  const current = detail.current;
  const quarter = detail.meta.quarter;
  const timeline = salesTimeline(detail, all);
  const { latestObserved, showFullHistory, forecastQuarters, hasAverageForecast } = timeline;
  const monthly = metricValue('sales', current, quarter);
  const rank = monthly == null ? undefined : '서울 ' + cityPosition(monthly, city);
  return <>
    {rank && <p className="report-section-context">{rank} / 매출 높은 순</p>}
    <Stats items={[
      ['카페 한 곳 월평균 매출', measure(monthly, '만 원'), `전년 동분기 대비 ${percent(current?.average_sales_yoy_pct)}`],
      ['상권 카페 전체 분기 매출', measure(current?.total_sales_krw == null ? null : current.total_sales_krw / 100_000_000, '억 원'),
        `전년 동분기 대비 ${percent(current?.sales_yoy_pct)}`],
      ['다음 두 분기 매출 예측', percent(hasAverageForecast ? market?.forecast_average_sales_change_pct : null),
        '카페 한 곳 매출의 전년 동분기 대비 변화'],
      ['건당 평균 결제액', measure(current?.average_payment_krw, '원')],
    ]} />
    {latestObserved ? <>
      {showFullHistory
        ? <p className="report-data-note">최근 2년 동안 실제 매출 관측값이 없어 전체 관측 기간을 표시했어요. 마지막 관측은 {quarterLabel(latestObserved.quarter)}예요.</p>
        : <div className="segmented sub-tabs report-period" role="group" aria-label="매출 추세 표시 기간">
          <button className={!all ? 'active' : ''} aria-pressed={!all} onClick={() => setAll(false)}>최근 3년</button>
          <button className={all ? 'active' : ''} aria-pressed={all} onClick={() => setAll(true)}>전체 기간</button>
        </div>}
      <div id="chart-sales" className="cafe-evidence-target" role="group" aria-label="실제 매출과 전망 그래프" tabIndex={-1}>
        <CafeSalesChart timeline={timeline} quarter={quarter} />
      </div>
      <p className="report-data-note">{forecastQuarters.length
        ? `${forecastQuarters.map(quarterLabel).join(', ')} 매출은 모델 예측이에요. 새 관측값이 공개되면 갱신될 수 있으며 실제 매출과 다를 수 있어요.`
        : '이 상권과 기준 분기에 제공되는 매출 예측이 없어요.'}</p>
    </> : <p className="notice">전체 기간에 공개된 실제 매출 관측값이 없어 매출 추이와 예측을 표시할 수 없어요.</p>}
  </>;
}

function Competition({ detail, market, city }: { detail: Detail; market: MarketArea | undefined; city: number[] }) {
  const current = detail.current;
  const franchise = current?.store_count && market?.franchise_store_count != null
    ? market.franchise_store_count / current.store_count * 100 : null;
  const pair = market?.opened_store_count != null || market?.closed_store_count != null
    ? `${measure(market.opened_store_count, '곳')} / ${measure(market.closed_store_count, '곳')}` : '자료 없음';

  return <>
    <Stats items={[
      ['상권 안 카페 수', measure(current?.store_count, '곳'), current ? '서울 ' + cityPosition(current.store_count, city, true) : undefined],
      ['전년 동분기 대비 카페 수', percent(current?.stores_yoy_pct)],
      ['이번 분기 개업 / 폐업', pair],
      ['프랜차이즈', measure(market?.franchise_store_count, '곳'), franchise == null ? undefined : `전체 카페의 ${measure(franchise, '%')}`],
    ]} />
    <h3 id="chart-competition" className="cafe-evidence-target" tabIndex={-1}>카페 수와 상권 전체 매출 추이</h3>
    {detail.observations.length ? <div className="cafe-competition-chart"><CompetitionChart detail={detail} showForecast /></div>
      : <p className="notice">표시할 분기 자료가 없어요.</p>}
    <p className="report-data-note">개업과 폐업 건수는 참고용으로 제공해요.</p>
  </>;
}

function showChart(target: OverviewTarget) {
  const id = document.getElementById(`chart-${target}`) ? `chart-${target}` : `sec-${target}`;
  focusOverviewTarget(id);
}

export default function CafeReport({ area, areas, concerns, openSection, quarter, market, city, aiEnabled, onBack, onSwitch, onSection,
  savedRentals, onToggleRental, onVisits }: {
  area: Area; areas: Area[]; concerns: Concern[]; openSection: ReportSection; quarter: string;
  market: MarketArea | undefined; city: Record<Concern, number[]>; aiEnabled: boolean; onBack: () => void;
  onSwitch: (code: string) => void; onSection: (section: ReportSection) => void;
  savedRentals: Rental[]; onToggleRental: (rental: Rental) => void; onVisits: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<{ detail?: Detail; error?: string }>();
  const chartJump = useRef<OverviewTarget | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<Detail>(`/areas/${area.code}/analysis?quarter=${encodeURIComponent(quarter)}`, { signal: controller.signal })
      .then(detail => setLoad({ detail }))
      .catch(error => { if (!controller.signal.aborted) setLoad({ error: error.message }); });
    return () => controller.abort();
  }, [area.code, attempt, quarter]);

  const detail = load?.detail;
  const current = detail?.current ?? market;
  useEffect(() => {
    if (!detail) return;
    const frame = requestAnimationFrame(() => {
      const target = chartJump.current;
      chartJump.current = null;
      if (target && target === openSection) showChart(target);
      else if (openSection === 'overview') window.scrollTo(0, 0);
      else document.getElementById(`sec-${openSection}`)?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [openSection, detail]);

  const showEvidence = (target: OverviewTarget) => {
    if (target === openSection) {
      showChart(target);
      return;
    }
    chartJump.current = target;
    onSection(target);
  };

  const order = [...concerns, ...CONCERNS.filter(item => !concerns.includes(item))];
  const sections: ReportSection[] = ['overview', ...order, 'rent'];
  const historical = detail?.observations.find(item => item.quarter === offsetQuarter(quarter, -4));
  const txPerStore = historical?.store_count && historical.transaction_count != null ? historical.transaction_count / historical.store_count : null;
  const changes = [
    ['카페 한 곳당 매출', current?.average_sales_yoy_pct],
    ['카페 한 곳당 결제 건수', percentChange(current?.transactions_per_store ?? null, txPerStore)],
    ['카페 수', current?.stores_yoy_pct],
  ] as const;
  const changesWithData = changes.filter(([, value]) => value != null);
  const observations = changesWithData.map(([label, value]) => `${label} ${percent(value)}`);
  const overviewSummary = <div className="report-overview-summary">
    <h3>{aiEnabled ? 'AI 해설' : '지표 요약'}</h3>
    <CafeOverview enabled={aiEnabled} scope="detail" codes={[area.code]} concerns={concerns}
      quarter={quarter} onNavigate={showEvidence} fallback={
        <p>{observations.length ? `전년 같은 분기 대비 ${observations.join(', ')}로 집계됐어요.`
          : '전년과 비교할 수 있는 지표가 아직 없어요.'}</p>
      } />
    {!aiEnabled && <small>상권 종합 상태는 전체 분기 매출과 카페 수의 전년 동분기 대비 증감으로 분류해요.</small>}
  </div>;
  const contents: Record<ReportSection, ReactNode> | null = detail ? {
    overview: <>
      {aiEnabled && overviewSummary}
      <div className="report-overview-status">
        <span>상권 종합 상태</span><strong>{current?.competition_type ?? '자료 부족'}</strong>
      </div>
      <Stats items={changes.map(([label, value]) => [label + ' 변화율', percent(value), '전년 동분기 대비'])} />
      {aiEnabled
        ? <p className="report-data-note">상권 종합 상태는 전체 분기 매출과 카페 수의 전년 동분기 대비 증감으로 분류해요.</p>
        : overviewSummary}
    </>,
    sales: <Sales detail={detail} city={city.sales} market={market} />,
    demand: <Demand detail={detail} city={city.demand} />,
    competition: <Competition detail={detail} market={market} city={city.competition} />,
    rent: <CafeLocations detail={detail} savedRentals={savedRentals} onToggleRental={onToggleRental} onVisits={onVisits} />,
  } : null;

  return <div className="report">
    <header className="report-head">
      <button className="link" onClick={onBack}>← {areas.length >= 2 ? '후보 비교로' : '후보 선택으로'}</button>
      <div className="report-title"><div><h1>{area.name}</h1>
        <p className="muted">{area.district} / {area.administrative_dong} / {area.category} / 카페 {measure(current?.store_count, '곳')} / {quarterLabel(quarter)} 기준</p></div>
        {areas.length > 1 && <label className="report-switch">다른 후보
          <select value={area.code} onChange={event => onSwitch(event.target.value)}>{areas.map(item =>
            <option key={item.code} value={item.code}>{item.name}</option>)}</select>
        </label>}
      </div>
      {concerns.length > 0 && <ul className="verdict-row">{concerns.map((metric, index) => <li key={metric}>
        <b>{index + 1}순위 {METRICS[metric].label}</b><strong>{metricValue(metric, current, quarter) != null && (metric === 'sales' ? '월 ' : metric === 'demand' ? '하루 ' : '')}{measure(metricValue(metric, current, quarter), METRICS[metric].unit)}</strong>
      </li>)}</ul>}
    </header>
    {!load && <p className="panel" role="status">상권 상세 자료를 불러오고 있어요.</p>}
    {load?.error && <p className="notice alert" role="alert">{load.error} <button onClick={() => { setLoad(undefined); setAttempt(n => n + 1); }}>다시 시도</button></p>}
    {contents && <>
      <nav className="segmented report-tabs" aria-label="상세 리포트 바로가기">{sections.map(section =>
        <button key={section} className={openSection === section ? 'active' : ''} aria-current={openSection === section ? 'location' : undefined}
          onClick={() => {
            if (openSection === section) document.getElementById(`sec-${section}`)?.scrollIntoView({ block: 'start' });
            onSection(section);
          }}>
          {SECTION_NAMES[section]}{concerns.includes(section as Concern) && <b className="tab-rank">{concerns.indexOf(section as Concern) + 1}</b>}
        </button>)}</nav>
      {sections.map(section => <section id={`sec-${section}`} key={section} className="report-section" tabIndex={-1}>
        <h2 className="report-sec-title">{SECTION_NAMES[section]}</h2><p className="report-question">{QUESTIONS[section]}</p>
        {contents[section]}
      </section>)}
    </>}
  </div>;
}
