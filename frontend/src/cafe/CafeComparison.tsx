import { useEffect, useState } from 'react';
import { api } from '../api';
import {
  CHART_COLORS, CONCERNS, METRICS, MISSING, cityPosition, measure, metricValue, money, offsetQuarter, quarterLabel, rentSummary,
  type Concern,
} from '../cafeMetrics';
import type { Area, Comparison, MarketArea } from '../types';
import { Histogram, Timeline } from './CafeCharts';
import CafeOverview, { focusOverviewTarget, type OverviewTarget } from './CafeOverview';

export type ReportSection = 'overview' | Concern | 'rent';

function MetricButtons({ value, onChange, label }: { value: Concern; onChange: (metric: Concern) => void; label: string }) {
  return <div className="seg-toggle" role="group" aria-label={label}>{CONCERNS.map(metric =>
    <button key={metric} className={value === metric ? 'on' : undefined} aria-pressed={value === metric}
      onClick={() => onChange(metric)}>{METRICS[metric].label}</button>)}</div>;
}

export default function CafeComparison({ areas, market, concerns, quarter, city, aiEnabled, onPick, onConcerns, onReport }: {
  areas: Area[]; market: Map<string, MarketArea>; concerns: Concern[]; quarter: string; city: Record<Concern, number[]>;
  aiEnabled: boolean;
  onPick: () => void; onConcerns: () => void; onReport: (code: string, section: ReportSection) => void;
}) {
  const [metric, setMetric] = useState(concerns[0]);
  const [descending, setDescending] = useState(!METRICS[concerns[0]].lowerIsBetter);
  const [load, setLoad] = useState<{ key: string; data?: Comparison; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const codes = areas.map(area => area.code).join(',');
  const requestKey = `${quarter}:${codes}:${attempt}`;

  useEffect(() => {
    const controller = new AbortController();
    api<Comparison>('/comparisons', {
      method: 'POST', body: JSON.stringify({ area_codes: codes.split(','), quarter }), signal: controller.signal,
    }).then(data => setLoad({ key: requestKey, data })).catch(error => {
      if (!controller.signal.aborted) setLoad({ key: requestKey, error: error.message });
    });
    return () => controller.abort();
  }, [codes, quarter, requestKey]);

  const result = load?.key === requestKey ? load : undefined;
  const items = new Map(result?.data?.items.map(item => [item.area.code, item]));
  const rows = areas.map((area, index) => {
    const current = market.get(area.code) ?? items.get(area.code)?.metrics;
    return { area, color: CHART_COLORS[index], values: {
      sales: metricValue('sales', current, quarter), demand: metricValue('demand', current, quarter),
      competition: metricValue('competition', current, quarter),
    } };
  });
  const sorted = rows.slice().sort((a, b) => {
    const first = a.values[metric], second = b.values[metric];
    if (first == null) return second == null ? 0 : 1;
    if (second == null) return -1;
    return descending ? second - first : first - second;
  });
  const columns = [...concerns, ...CONCERNS.filter(item => !concerns.includes(item))];
  const quarters = [-3, -2, -1, 0].map(offset => offsetQuarter(quarter, offset));
  const points = quarters.map(q => ({
    quarter: q, ...Object.fromEntries(rows.map(({ area }) => {
      const observation = items.get(area.code)?.observations.find(item => item.quarter === q);
      return [area.code, metricValue(metric, observation ?? (q === quarter ? market.get(area.code) : null), q)];
    })),
  }));
  const chooseMetric = (item: Concern) => { setMetric(item); setDescending(!METRICS[item].lowerIsBetter); };
  const showEvidence = (target: OverviewTarget) => {
    if (target !== 'rent') chooseMetric(target);
    focusOverviewTarget(target === 'rent' ? 'rent-title' : 'table-title');
  };

  return <div className="compare">
    <header className="compare-head">
      <div><h1>후보 {areas.length}곳 비교</h1><p className="muted small data-asof">서울시 상권 통계 {quarterLabel(quarter)} 기준이에요.</p></div>
      <div className="edit-links small"><button className="link" onClick={onPick}>후보 바꾸기</button><button className="link" onClick={onConcerns}>고민 순서 바꾸기</button></div>
    </header>
    <section className="panel cafe-summary" aria-labelledby="answer-title">
      <h2 id="answer-title">그래서 어디가 나아요?</h2>
      <p className="muted small">고민 순서 / {concerns.map(item => METRICS[item].label).join(' → ')}</p>
      {aiEnabled && <h3 className="cafe-ai-title">AI 해설</h3>}
      <CafeOverview enabled={aiEnabled} scope="comparison" codes={codes.split(',')} concerns={concerns}
        quarter={quarter} onNavigate={showEvidence} fallback={
          <ol className="cafe-concern-answers" aria-label="고민 순위별 지표 요약">{concerns.map((item, index) => {
            const { basis, label, lowerIsBetter, unit } = METRICS[item];
            const values = rows.flatMap(row => row.values[item] == null ? [] : [row.values[item]!]);
            const best = lowerIsBetter ? Math.min(...values) : Math.max(...values);
            const leaders = rows.filter(row => row.values[item] === best).map(row => row.area.name);
            return <li key={item}>
              <strong>{index + 1}순위 {label}</strong>
              <p>{leaders.length > 0
                ? `${values.length > 1 ? (lowerIsBetter ? '가장 적은 후보' : '가장 높은 후보') : '값이 있는 후보'} / ${leaders.join(', ')} / ${basis} ${measure(best, unit)}`
                : '이 지표의 값을 확인할 수 있는 후보가 없어요.'}</p>
            </li>;
          })}</ol>
        } />
    </section>
    <section className="panel" aria-labelledby="table-title">
      <div className="section-head"><h2 id="table-title" className="cafe-evidence-target" tabIndex={-1}>왜 그런가요? 한눈에 비교</h2>
        <p className="muted small">고민 이름을 누르면 그 기준으로 정렬돼요. 값을 누르면 해당 상세 분석으로 이동해요.</p></div>
      <div className="table-scroll"><table className="overview-table">
        <thead><tr><th scope="col" className="area-col">상권</th>{columns.map(item => <th scope="col" key={item}
          className={item === metric ? 'active-col' : undefined} aria-sort={item !== metric ? 'none' : descending ? 'descending' : 'ascending'}>
          <button className="sort-btn" onClick={() => item === metric ? setDescending(!descending) : chooseMetric(item)}>
            {METRICS[item].label} {item === metric && (descending ? '↓' : '↑')}
          </button>
          <small>{METRICS[item].basis}{concerns.includes(item) && ` / ${concerns.indexOf(item) + 1}순위`}</small>
        </th>)}</tr></thead>
        <tbody>{sorted.map(({ area, color, values }, index) => <tr key={area.code}>
          <th scope="row"><div className="area-head"><span className="row-rank">{index + 1}</span>
            <div><button className="compare-name" style={{ color }} onClick={() => onReport(area.code, 'overview')}>{area.name}</button>
              <div className="small muted">{area.district}</div></div>

          </div></th>
          {columns.map(item => {
            const value = values[item];
            const available = rows.flatMap(row => row.values[item] == null ? [] : [row.values[item]!]);
            const distinct = new Set(available).size > 1;
            const { lowerIsBetter } = METRICS[item];
            const [lowest, highest] = [Math.min(...available), Math.max(...available)];
            const [best, worst] = lowerIsBetter ? [lowest, highest] : [highest, lowest];
            const grade = value == null ? 'missing' : distinct && value === best ? 'good'
              : distinct && value === worst ? 'caution' : '';
            return <td className={item === metric ? 'active-col' : undefined} key={item}>
              <button className={`cafe-metric-cell ${grade}`} onClick={() => onReport(area.code, item)}>
                <strong>{measure(value, METRICS[item].unit)}</strong>
                {value != null && <small>{cityPosition(value, city[item], lowerIsBetter)}</small>}
              </button>
            </td>;
          })}
        </tr>)}</tbody>
      </table></div>
      <p className="muted small table-foot">파랑은 각 기준에서 유리한 값이에요. 매출과 손님은 많을수록, 카페 수는 적을수록 유리하게 표시해요. 서울 상위 비율도 같은 순서로 계산해요.</p>
    </section>
    <section className="panel" aria-labelledby="hist-title">
      <h2 id="hist-title">서울 안에서 어디쯤일까요?</h2>
      <p className="muted small">{METRICS[metric].basis} ({METRICS[metric].unit}) / 서울 상권 {measure(city[metric].length, '곳')}</p>
      <MetricButtons value={metric} onChange={chooseMetric} label="분포 고민 고르기" />
      <Histogram values={city[metric]} markers={rows.map(row => ({ code: row.area.code, label: row.area.name, value: row.values[metric], color: row.color }))} unit={METRICS[metric].unit} lowerIsBetter={METRICS[metric].lowerIsBetter} />
    </section>
    <section className="panel" aria-labelledby="trend-title">
      <h2 id="trend-title">최근 1년 추세</h2>
      <p className="muted small">최근 4개 분기 {METRICS[metric].basis} ({METRICS[metric].unit})</p>
      <MetricButtons value={metric} onChange={chooseMetric} label="추세 고민 고르기" />
      {result?.data && <Timeline points={points} series={rows.map(({ area, color }) => ({ key: area.code, label: area.name, color }))}
        label="최근 4분기 후보 실제 값 추세" units={{ main: METRICS[metric].unit }} compressScale />}
      {result?.data && <p className="muted small trend-axis-note">세로축은 큰 값 사이의 간격을 줄여 작은 상권의 움직임도 보이게 했어요. 눈금은 실제 값이에요.</p>}
      {!result && <p className="notice" role="status">최근 분기 자료를 불러오고 있어요.</p>}
      {result?.error && <p className="notice alert" role="alert">{result.error} <button onClick={() => setAttempt(value => value + 1)}>다시 시도</button></p>}
    </section>
    <section className="panel" aria-labelledby="rent-title">
      <h2 id="rent-title" className="cafe-evidence-target" tabIndex={-1}>임대 비교</h2><p className="muted small">수집한 1층 광고 매물 기준이에요.</p>
      <div className="table-scroll"><table className="rent-table">
        <thead><tr><th scope="col">상권</th><th scope="col">10평당 평균 월세</th><th scope="col">평균 보증금</th><th scope="col">매물 수</th></tr></thead>
        <tbody>{sorted.map(({ area }) => {
          const item = items.get(area.code);
          const summary = item && rentSummary(item.rentals.filter(rental => rental.floor === '1층'));
          return <tr key={area.code}><th scope="row"><button className="link" onClick={() => onReport(area.code, 'rent')}>{area.name}</button></th>
            {summary ? <><td>{money(summary.averageTenPyeong)}{summary.sampleCount > 0 && <small> ({summary.sampleCount}건)</small>}</td>
              <td>{money(summary.averageDeposit)}</td><td>{measure(summary.count, '건')}</td></>
              : <td colSpan={3}>{result?.error ? MISSING : '불러오는 중'}</td>}
          </tr>;
        })}</tbody>
      </table></div>
      <p className="muted small">매물별 ㎡당 월세의 평균을 10평(약 33㎡)으로 환산했어요. 면적이나 월세가 없거나 월세 단위 오류가 의심되는 광고는 월세 평균에서 제외했어요. 계약 조건은 광고와 다를 수 있어요.</p>
    </section>
  </div>;
}
