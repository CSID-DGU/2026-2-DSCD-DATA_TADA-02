import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import {
  CONCERNS, METRICS, cityPosition, daysInQuarter, measure, metricValue, money, offsetQuarter, percent, percentChange, quarterLabel, salesTimeline,
  type Concern,
} from '../cafeMetrics';
import type { Area, Bin, Detail, MarketArea } from '../types';
import { Timeline } from './CafeCharts';
import type { ReportSection } from './CafeComparison';
import CafeLocations from './CafeLocations';

const SECTION_NAMES: Record<ReportSection, string> = {
  overview: '상권 요약', sales: '매출과 전망', demand: '손님', competition: '카페 수', rent: '임대료와 주변', checklist: '현장 체크리스트',
};
const QUESTIONS: Record<ReportSection, string> = {
  overview: '상권의 전체적인 상황은 어떨까?', sales: METRICS.sales.title, demand: METRICS.demand.title,
  competition: METRICS.competition.title, rent: '임대료를 감당할 수 있을까?', checklist: '직접 가서 뭘 봐야 해?',
};

function Stats({ items }: { items: [label: string, value: ReactNode, caption?: string][] }) {
  return <div className="stat-tiles">{items.map(([label, value, caption]) =>
    <div key={label}><span>{label}</span><strong>{value}</strong>{caption && <small>{caption}</small>}</div>)}</div>;
}

const totalTenThousand = (value: number | null | undefined) => value == null ? null : value / 10_000;
const strongest = (bins: Bin[] | undefined) => bins?.filter(bin => bin.value != null)
  .sort((a, b) => b.value! - a.value!)[0]?.label;

function Demand({ detail }: { detail: Detail }) {
  const [mode, setMode] = useState<'transactions' | 'floating_population'>('transactions');
  const tx = detail.demand.transactions;
  const pop = detail.demand.floating_population;
  const days = daysInQuarter(detail.meta.quarter);
  const bins = detail.demand[mode];
  const peak = (weekday: Bin[] | undefined, time: Bin[] | undefined) =>
    [strongest(weekday), strongest(time)].filter(Boolean).join(' / ') || '자료 없음';

  return <>
    <Stats items={[
      ['카페 한 곳 하루 결제', measure(metricValue('demand', detail.current, detail.meta.quarter), '건')],
      ['결제가 많은 요일과 시간', peak(tx?.weekday, tx?.time)],
      ['하루 유동인구', measure(pop?.total == null ? null : pop.total / days, '명')],
      ['유동인구가 많은 요일과 시간', peak(pop?.weekday, pop?.time)],
    ]} />
    <div className="segmented sub-tabs" role="group" aria-label="손님 분포 지표">
      <button className={mode === 'transactions' ? 'active' : ''} aria-pressed={mode === 'transactions'} onClick={() => setMode('transactions')}>결제 건수</button>
      <button className={mode === 'floating_population' ? 'active' : ''} aria-pressed={mode === 'floating_population'} onClick={() => setMode('floating_population')}>유동인구</button>
    </div>
    {bins ? <div className="demand-grid">
      {(['weekday', 'time', 'age'] as const).map((axis, index) => {
        const max = Math.max(...bins[axis].map(bin => bin.value ?? 0), 0);
        return <div className="cafe-demographic" key={axis}>
          <h3>{['요일별 일평균', '시간대별 분기 합계', '연령대별 분기 합계'][index]}</h3>
          {bins[axis].map(bin => <div className="cafe-bar-row" key={bin.label}>
            <span>{bin.label}</span>
            <span className="cafe-bar-track" aria-hidden="true"><i className={bin.value === max && max > 0 ? 'peak' : ''}
              style={{ width: `${max ? (bin.value ?? 0) / max * 100 : 0}%` }} /></span>
            <strong>{measure(bin.value, mode === 'floating_population' ? '명' : bins.unit)}</strong>
          </div>)}
        </div>;
      })}
    </div> : <p className="notice">선택한 분기에 해당 분포 자료가 없어요.</p>}
    <p className="muted small">한 사람이 여러 번 결제할 수 있어요. 유동인구는 서울시 상권 통계 기준이에요.</p>
  </>;
}

function Sales({ detail, city }: { detail: Detail; city: number[] }) {
  const current = detail.current;
  const quarter = detail.meta.quarter;
  const { points, latestObserved, showFullHistory, forecastQuarters } = salesTimeline(detail);
  return <>
    <Stats items={[
      ['카페 한 곳 월평균 매출', measure(metricValue('sales', current, quarter), '만 원'), `전년 동분기 대비 ${percent(current?.average_sales_yoy_pct)}`],
      ['상권 전체 분기 매출', money(current?.total_sales_krw), `전년 동분기 대비 ${percent(current?.sales_yoy_pct)}`],
      ['건당 평균 결제액', measure(current?.average_payment_krw, '원')],
      ['서울 내 매출 위치', cityPosition(metricValue('sales', current, quarter), city)],
    ]} />
    <h3>{forecastQuarters.length ? '월평균 매출 추이와 전망' : '월평균 매출 추이'}</h3>
    {latestObserved ? <>
      {showFullHistory && <p className="muted small">최근 2년 동안 실제 매출 관측값이 없어 전체 관측 기간을 표시했어요. 마지막 관측은 {quarterLabel(latestObserved.quarter)}예요.</p>}
      <Timeline points={points} units={{ main: '만 원' }}
        label={forecastQuarters.length ? '카페 한 곳 월평균 매출과 예측' : '카페 한 곳 월평균 매출'}
        series={[{ key: 'observed', label: '실제 매출', color: '#3182F6' },
          ...(forecastQuarters.length ? [{ key: 'forecast', label: '예측 매출', color: '#8B5CF6', dashed: true }] : [])]} />
      <p className="notice">{forecastQuarters.length
        ? `${forecastQuarters.map(quarterLabel).join(', ')}의 점선은 모델 예측이에요. 실제 매출은 예측과 다를 수 있어요.`
        : '이 상권과 기준 분기에 제공되는 매출 예측이 없어요.'}</p>
    </> : <p className="notice">전체 기간에 공개된 실제 매출 관측값이 없어 매출 추이와 예측을 표시할 수 없어요.</p>}
  </>;
}

function Competition({ detail, market }: { detail: Detail; market: MarketArea | undefined }) {
  const current = detail.current;
  const franchise = current?.store_count && market?.franchise_store_count != null
    ? market.franchise_store_count / current.store_count * 100 : null;
  const points = detail.observations.slice(-12).map(item => ({
    quarter: item.quarter, stores: item.store_count, sales: totalTenThousand(item.total_sales_krw),
  }));
  const pair = market?.opened_store_count != null || market?.closed_store_count != null
    ? `${measure(market.opened_store_count, '곳')} / ${measure(market.closed_store_count, '곳')}` : '자료 없음';

  return <>
    <Stats items={[
      ['상권 안 카페 수', measure(current?.store_count, '곳')],
      ['전년 동분기 대비 카페 수', percent(current?.stores_yoy_pct)],
      ['이번 분기 개업 / 폐업', pair],
      ['프랜차이즈', measure(market?.franchise_store_count, '곳'), franchise == null ? undefined : `전체 카페의 ${measure(franchise, '%')}`],
    ]} />
    <h3>카페 수와 상권 전체 매출 추이</h3>
    <div className="cafe-competition-trends">
      {[
        { key: 'stores', label: '카페 수', unit: '곳', color: '#3182F6' },
        { key: 'sales', label: '상권 전체 분기 매출', unit: '만 원', color: '#8754D3' },
      ].map(({ key, label, unit, color }) => <div className="cafe-competition-trend" key={key}>
        <h4>{label} <span>({unit})</span></h4>
        <Timeline label={label + ' 추이'} units={{ main: unit }} points={points} series={[{ key, label, color }]} compact />
      </div>)}
    </div>
    <p className="muted small">점포 수와 개업 및 폐업 건수는 서울시 상권 통계 기준이에요.</p>
  </>;
}

function Checklist({ detail, order }: { detail: Detail; order: Concern[] }) {
  const current = detail.current;
  const weekday = strongest(detail.demand.transactions?.weekday);
  const checks: Record<Concern, string> = {
    sales: current?.average_sales_yoy_pct != null && current.average_sales_yoy_pct < 0
      ? '매출이 줄어든 상권이에요. 평일과 주말에 주변 카페가 얼마나 차는지 확인해 보세요.'
      : '주변 카페의 메뉴 가격과 시간대별 좌석 이용을 확인해 보세요.',
    demand: weekday ? `결제가 많은 ${weekday}요일에 방문해 보행량과 카페 입장을 따로 세어 보세요.`
      : '평일과 주말에 방문해 시간대별 보행량과 카페 입장을 따로 세어 보세요.',
    competition: '지도에 보이지 않는 카페와 새로 공사하는 매장도 확인하고, 메뉴와 주요 손님이 겹치는지 살펴보세요.',
  };
  return <div className="panel checklist"><ul>
    {order.map(metric => <li key={metric}><label><input type="checkbox" /> <span>{checks[metric]}</span></label></li>)}
    <li><label><input type="checkbox" /> <span>매물의 층, 보증금, 월세, 관리비와 권리금을 중개사무소에서 확인해 보세요.</span></label></li>
  </ul></div>;
}

export default function CafeReport({ area, areas, concerns, openSection, quarter, market, city, onBack, onSwitch, onSection }: {
  area: Area; areas: Area[]; concerns: Concern[]; openSection: ReportSection; quarter: string;
  market: MarketArea | undefined; city: Record<Concern, number[]>; onBack: () => void;
  onSwitch: (code: string) => void; onSection: (section: ReportSection) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<{ detail?: Detail; error?: string }>();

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
      if (openSection === 'overview') window.scrollTo(0, 0);
      else document.getElementById(`sec-${openSection}`)?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [openSection, detail]);

  const order = [...concerns, ...CONCERNS.filter(item => !concerns.includes(item))];
  const sections: ReportSection[] = ['overview', ...order, 'rent', 'checklist'];
  const historical = detail?.observations.find(item => item.quarter === offsetQuarter(quarter, -4));
  const txPerStore = historical?.store_count && historical.transaction_count != null ? historical.transaction_count / historical.store_count : null;
  const contents: Record<ReportSection, ReactNode> | null = detail ? {
    overview: <>
      <h3>{current?.competition_type ?? '자료 부족'}</h3>
      <p className="muted small">상권 전체 분기 매출과 카페 수의 전년 동분기 증감으로 분류했어요.</p>
      <Stats items={[
        ['카페 한 곳당 매출 변화율', percent(current?.average_sales_yoy_pct), '전년 동분기 대비'],
        ['카페 한 곳당 결제 건수 변화율', percent(percentChange(current?.transactions_per_store ?? null, txPerStore)), '전년 동분기 대비'],
        ['카페 수 변화율', percent(current?.stores_yoy_pct), '전년 동분기 대비'],
      ]} />
    </>,
    sales: <Sales detail={detail} city={city.sales} />,
    demand: <Demand detail={detail} />,
    competition: <Competition detail={detail} market={market} />,
    rent: <CafeLocations detail={detail} />,
    checklist: <Checklist detail={detail} order={concerns.length ? concerns : order} />,
  } : null;

  return <div className="report">
    <header className="report-head">
      <button className="link" onClick={onBack}>← {areas.length >= 2 ? '후보 비교로' : '후보 선택으로'}</button>
      <div className="report-title"><div><h1>{area.name}</h1>
        <p className="muted">{area.district} / {area.administrative_dong} / {area.category} / {quarterLabel(quarter)} 기준</p></div>
        {areas.length > 1 && <label className="report-switch">다른 후보
          <select value={area.code} onChange={event => onSwitch(event.target.value)}>{areas.map(item =>
            <option key={item.code} value={item.code}>{item.name}</option>)}</select>
        </label>}
      </div>
      {concerns.length > 0 && <ul className="verdict-row">{concerns.map((metric, index) => <li key={metric}>
        <b>{index + 1}순위 {METRICS[metric].label}</b><strong>{measure(metricValue(metric, current, quarter), METRICS[metric].unit)}</strong>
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
      {sections.map(section => <section id={`sec-${section}`} key={section} className="report-section">
        <h2 className="report-sec-title">{SECTION_NAMES[section]}</h2><p className="report-question">{QUESTIONS[section]}</p>
        {contents[section]}
      </section>)}
    </>}
  </div>;
}
