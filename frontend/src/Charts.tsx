import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, DefaultTooltipContent, DefaultZIndexes, Line, ReferenceArea, ResponsiveContainer, Tooltip, usePlotArea, useXAxisScale, useYAxisScale, XAxis, YAxis, ZIndexLayer } from 'recharts';
import AnalysisIcon from './AnalysisIcon';
import { forecastStoreCounts, offsetQuarter, salesTimeline } from './cafeMetrics';
import type { Detail, Distribution } from './types';

const totalColor = 'var(--sales-total)';
const averageColor = 'var(--sales-average)';
const shortQuarter = (quarter: string) => `${quarter.slice(2, 4)}.${quarter.slice(-1)}Q`;
const totalLabel = (value: unknown) => Number(value).toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const averageLabel = (value: unknown) => Number(value).toLocaleString('ko-KR', { maximumFractionDigits: 0 });
const BLUE = '#3182F6';
const GREY_BAR = '#E5E8EB';
const TICK = { fill: '#6B7684', fontSize: 12 };

export function TrendChart({ detail, recent, setRecent }: { detail: Detail; recent: boolean; setRecent: (recent: boolean) => void }) {
  const isDemo = detail.meta.data_mode === 'demo';
  const forecastLabel = isDemo ? '가상 예측' : '예측';
  const observations = recent ? detail.observations.slice(-12) : detail.observations;
  const lastObservedQuarter = observations.at(-1)?.quarter;
  const forecastPoints = detail.forecast?.points.slice(0, 2) ?? [];
  const hasTotalForecast = forecastPoints.some(point => point.total_sales_krw != null);
  const hasAverageForecast = forecastPoints.some(point => point.average_sales_krw != null);
  const hasForecast = hasTotalForecast || hasAverageForecast;
  const actual = observations.map((row, i) => {
    const latest = i === observations.length - 1;
    const total = row.total_sales_krw == null ? null : row.total_sales_krw / 1e8;
    const average = row.average_sales_krw == null ? null : row.average_sales_krw / 10000;
    return { quarter: row.quarter, total, average,
      forecastTotal: latest && hasTotalForecast ? total : null,
      forecastAverage: latest && hasAverageForecast ? average : null,
    };
  });
  const future = forecastPoints.map(point => {
    const total = point.total_sales_krw == null ? null : point.total_sales_krw / 1e8;
    const average = point.average_sales_krw == null ? null : point.average_sales_krw / 10000;
    return { quarter: point.quarter, total: null, average: null, forecastTotal: total, forecastAverage: average,
      range80: point.lower80_krw != null && point.upper80_krw != null ? [point.lower80_krw / 10000, point.upper80_krw / 10000] : null,
      range90: point.lower90_krw != null && point.upper90_krw != null ? [point.lower90_krw / 10000, point.upper90_krw / 10000] : null,
    };
  });
  const hasRange80 = future.some(point => point.range80 != null);
  const hasRange90 = future.some(point => point.range90 != null);
  const data = [...actual, ...future];
  const forecastStartQuarter = data.find(row => row.forecastTotal != null || row.forecastAverage != null)?.quarter;
  return <section className="panel sales-trend">
    <div className="sales-trend-heading">
      <h2>매출 추세 <small>총매출액 / 점포당 평균 매출액</small></h2>
      <div className="segmented" aria-label="표시 기간">
        <button className={recent ? 'active' : ''} aria-pressed={recent} onClick={() => setRecent(true)}>최근 3년</button>
        <button className={!recent ? 'active' : ''} aria-pressed={!recent} onClick={() => setRecent(false)}>전체</button>
      </div>
      <div className="sales-legend" aria-label="그래프 범례">
        <span><i className="line-key total-key" aria-hidden="true" />총매출액(좌측)</span>
        <span><i className="line-key average-key" aria-hidden="true" />점포당 매출액(우측)</span>
        {hasForecast && <span><i className="forecast-key" aria-hidden="true" />예측</span>}
        {(hasRange80 || hasRange90) && <span><i className="range-key" aria-hidden="true" />점포당 매출 예측 범위</span>}
      </div>
    </div>
    <div className="sales-axis-labels"><span>총매출액 (억 원)</span><span>점포당 매출액 (만 원)</span></div>
    <div className="chart-container" role="img" aria-label={hasForecast ? '총매출액과 점포당 평균 매출의 과거 실선과 예측 점선' : '총매출액과 점포당 평균 매출의 과거 추세'}>
      <ResponsiveContainer width="100%" height={330}>
        <ComposedChart data={data} margin={{ top: 34, right: 10, bottom: 10, left: 6 }} accessibilityLayer>
          {forecastStartQuarter && <ForecastPeriodBackground startQuarter={forecastStartQuarter} />}
          <CartesianGrid stroke="#F2F4F6" vertical={false} />
          <XAxis dataKey="quarter" tick={TICK} axisLine={false} tickLine={false} tickFormatter={shortQuarter} tickMargin={8} minTickGap={15} padding={{ left: 22, right: 22 }} />
          <YAxis yAxisId="total" axisLine={false} tickLine={false} tick={{ fill: totalColor, fontSize: 12 }} domain={['auto', 'auto']} width={43} tickFormatter={v => String(v)} />
          <YAxis yAxisId="average" orientation="right" axisLine={false} tickLine={false} tick={{ fill: averageColor, fontSize: 12 }} domain={['auto', 'auto']} width={57} tickFormatter={averageLabel} />
          <Tooltip
            content={props => <DefaultTooltipContent {...props} payload={props.label === lastObservedQuarter
              ? props.payload.filter(({ dataKey }) => dataKey !== 'forecastTotal' && dataKey !== 'forecastAverage')
              : props.payload} />}
            labelFormatter={label => typeof label === 'string' ? shortQuarter(label) : label}
            formatter={(value, name) => [Array.isArray(value) ? value.map(averageLabel).join('~') : formatNumber(value), name]}
          />
          {hasRange90 && <Area yAxisId="average" dataKey="range90" type="linear" name="점포당 90% 범위 (만 원)" fill="#E8F3FF" fillOpacity={.7} stroke="none" />}
          {hasRange80 && <Area yAxisId="average" dataKey="range80" type="linear" name="점포당 80% 범위 (만 원)" fill="#C9E2FF" fillOpacity={.6} stroke="none" />}
          <Line yAxisId="total" dataKey="total" name="총매출액 (억 원)" stroke={totalColor} strokeWidth={2.5} dot={{ r: 3, fill: totalColor }} connectNulls={false} isAnimationActive={false} />
          <Line yAxisId="average" dataKey="average" name="점포당 평균 매출액 (만 원)" stroke={averageColor} strokeWidth={2.5} dot={{ r: 3, fill: averageColor }} connectNulls={false} isAnimationActive={false} />
          {hasTotalForecast && <Line yAxisId="total" dataKey="forecastTotal" name={`총매출액 ${forecastLabel} (억 원)`} stroke={totalColor} strokeWidth={2}
            strokeDasharray="7 5" dot={false} isAnimationActive={false} />}
          {hasAverageForecast && <Line yAxisId="average" dataKey="forecastAverage" name={`점포당 ${forecastLabel} (만 원)`} stroke={averageColor} strokeWidth={2}
            strokeDasharray="7 5" dot={false} isAnimationActive={false} />}
          <SalesChartAnnotations points={data.map(row => ({
            quarter: row.quarter, total: row.total ?? row.forecastTotal, average: row.average ?? row.forecastAverage,
          }))} observedCount={actual.length} recent={recent} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    {hasForecast && <p className="sales-forecast-note"><AnalysisIcon name="info" /><span>회색 배경은 예측선이 이어지는 구간이에요. 실제 매출은 예측값과 다를 수 있어요.{(hasRange80 || hasRange90) && ' 파란 음영은 점포당 평균 매출의 예측 범위예요.'}</span></p>}
    <details className="chart-data"><summary>그래프 수치 표로 보기</summary><div className="table-scroll"><table><thead><tr><th>분기</th><th>총매출액 (억 원)</th><th>점포당 평균 매출액 (만 원)</th><th>자료 구분</th></tr></thead>
      <tbody>{data.map((row, i) => <tr key={row.quarter}><td>{row.quarter}</td><td>{formatNumber(row.total ?? row.forecastTotal)}</td><td>{formatNumber(row.average ?? row.forecastAverage)}</td><td>{i < actual.length ? (isDemo ? '과거 예시' : '관측 통계') : forecastLabel}</td></tr>)}</tbody>
    </table></div></details>
  </section>;
}

function ForecastPeriodBackground({ startQuarter }: { startQuarter: string }) {
  const startX = useXAxisScale()?.(startQuarter);
  const plot = usePlotArea();
  if (startX == null || !plot) return null;

  return <ZIndexLayer zIndex={DefaultZIndexes.grid - 1}>
    <rect x={startX} y={plot.y} width={plot.x + plot.width - startX} height={plot.height}
      fill="#F2F4F6" fillOpacity={1} aria-hidden="true" pointerEvents="none" />
  </ZIndexLayer>;
}

function SalesChartAnnotations({ points, observedCount, recent }: {
  points: { quarter: string; total: number | null; average: number | null }[];
  observedCount: number;
  recent: boolean;
}) {
  const x = useXAxisScale();
  const totalY = useYAxisScale('total');
  const averageY = useYAxisScale('average');
  const plot = usePlotArea();
  if (!x || !totalY || !averageY || !plot) return null;

  const pointSpacing = plot.width / Math.max(1, points.length);
  return <g className="sales-point-labels" aria-hidden="true" pointerEvents="none">
    {points.map(({ quarter, total, average }, index) => {
      const forecast = index >= observedCount;
      const emphasized = index >= observedCount - 1;
      if (!emphasized && (!recent || pointSpacing < 46)) return null;
      // On a narrow chart the first of two forecast labels would overlap its neighbors.
      const showLabel = pointSpacing >= 34 || index !== observedCount || index === points.length - 1;
      const position = x(quarter);
      const blueY = total == null ? undefined : totalY(total);
      const tealY = average == null ? undefined : averageY(average);
      if (position == null) return null;
      const blueAbove = tealY == null || (blueY != null && blueY <= tealY);
      return <g key={quarter} className={emphasized ? 'sales-point-label' : 'sales-history-label'} textAnchor="middle">
        {forecast && blueY != null && <circle cx={position} cy={blueY} r={4} fill="#fff" stroke={totalColor} strokeWidth={2} />}
        {forecast && tealY != null && <circle cx={position} cy={tealY} r={4} fill="#fff" stroke={averageColor} strokeWidth={2} />}
        {showLabel && blueY != null && <text x={position} y={blueY + (blueAbove ? -9 : 15)} fill={totalColor}>{totalLabel(total)}</text>}
        {showLabel && tealY != null && <text x={position} y={tealY + (blueY != null && blueAbove ? 15 : -9)} fill={averageColor}>{averageLabel(average)}</text>}
      </g>;
    })}
  </g>;
}

function formatNumber(value: unknown) { return value == null ? '자료 없음' : Number(value).toLocaleString(undefined, { maximumFractionDigits: 1 }); }

export function CompetitionChart({ detail, showForecast = false }: { detail: Detail; showForecast?: boolean }) {
  const timeline = showForecast ? salesTimeline(detail) : undefined;
  const projectedStores = showForecast ? forecastStoreCounts(detail) : new Map<string, number>();
  const quarter = detail.meta.quarter;
  const forecastSales = new Map(timeline?.points.map(point => [point.quarter, point.forecastTotal]));
  const projected = [offsetQuarter(quarter, 1), offsetQuarter(quarter, 2)].map(target => ({
    quarter: target, stores: projectedStores.get(target) ?? null, sales: null,
    projectedSales: forecastSales.get(target) ?? null, isForecast: true,
  }));
  const lastForecast = projected.filter(row => row.stores != null || row.projectedSales != null).at(-1)?.quarter;
  const future = lastForecast ? projected.filter(row => row.quarter <= lastForecast) : [];
  const hasSalesForecast = future.some(row => row.projectedSales != null);
  const currentEstimate = forecastSales.get(quarter) ?? null;
  const actual = detail.observations.slice(-12).map(row => ({
    quarter: row.quarter, stores: row.store_count, sales: row.total_sales_krw == null ? null : row.total_sales_krw / 1e8,
    projectedSales: hasSalesForecast && row.quarter === quarter ? currentEstimate : null, isForecast: false,
  }));
  const data = [...actual, ...future];
  return <div className="chart-container" role="img" aria-label="분기별 카페 수와 상권 카페 매출">
    <div className="sales-axis-labels competition-axis">
      <span>카페 수 (곳){projectedStores.size > 0 && ' / 점선 테두리는 예측'}</span>
      <span>상권 카페 매출 (억 원){hasSalesForecast && ' / 점선은 예측'}</span>
    </div>
    <ResponsiveContainer width="100%" height={260} minWidth={0}>
      <ComposedChart data={data} margin={{ top: 12, right: 10, bottom: 6, left: 0 }} accessibilityLayer>
        {lastForecast && <ReferenceArea x1={currentEstimate == null ? future[0].quarter : quarter} x2={lastForecast}
          yAxisId="sales" fill="#dcecff" fillOpacity={.8} stroke="none" />}
        <XAxis dataKey="quarter" tickFormatter={shortQuarter} tick={TICK} axisLine={false} tickLine={false} minTickGap={12} />
        <YAxis yAxisId="stores" tick={TICK} axisLine={false} tickLine={false} width={40} allowDecimals={false} />
        <YAxis yAxisId="sales" orientation="right" tick={{ ...TICK, fill: BLUE }} axisLine={false} tickLine={false} width={46} />
        <Tooltip labelFormatter={label => typeof label === 'string' ? shortQuarter(label) : label}
          formatter={(value, name, item) => item.dataKey === 'stores' && item.payload?.isForecast && typeof value === 'number'
            ? [`약 ${Math.round(value).toLocaleString('ko-KR')}`, '카페 수 예측 (곳)'] : [formatNumber(value), name]}
          content={props => <DefaultTooltipContent {...props} payload={props.payload
            .filter(item => props.label !== quarter || item.dataKey !== 'projectedSales')
            .map(item => item.dataKey === 'stores' ? { ...item, color: 'var(--grey-700)' } : item)} />} />
        <Bar yAxisId="stores" dataKey="stores" name="카페 수 (곳)" fill={GREY_BAR} radius={[6, 6, 0, 0]} isAnimationActive={false}>
          {data.map(row => <Cell key={row.quarter} fill={row.isForecast ? '#f7fbff' : GREY_BAR}
            stroke={row.isForecast ? '#73849a' : undefined} strokeDasharray={row.isForecast ? '4 3' : undefined} />)}
        </Bar>
        <Line yAxisId="sales" dataKey="sales" name="상권 카페 매출 (억 원)" stroke={BLUE} strokeWidth={2.5} dot={{ r: 3, fill: BLUE }} isAnimationActive={false} />
        {hasSalesForecast && <Line yAxisId="sales" dataKey="projectedSales" name="상권 카페 매출 예측 (억 원)" stroke={BLUE}
          strokeDasharray="5 4" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />}
      </ComposedChart>
    </ResponsiveContainer>
  </div>;
}

export function DemandCharts({ distribution, highlight = {} }: {
  distribution: Distribution; highlight?: Partial<Record<'age' | 'weekday' | 'time', string[]>>;
}) {
  const emphasized = (dimension: 'age' | 'weekday' | 'time') => {
    if (highlight[dimension]?.length) return new Set(highlight[dimension]);
    const top = distribution[dimension].reduce<typeof distribution.age[number] | null>((best, bin) => bin.value != null && (best?.value == null || bin.value > best.value) ? bin : best, null);
    return new Set(top ? [top.label] : []);
  };
  return <div className="demand-grid">{(['age', 'weekday', 'time'] as const).map((dimension, index) => <section className={`panel ${dimension === 'time' ? 'wide' : ''}`} key={dimension}>
    <h2>{['연령별', '요일별', '시간대별'][index]} 분포</h2>
    <p className="muted">{distribution[`${dimension}_basis`]} / 단위: {distribution.unit}{highlight[dimension]?.length ? ' / 파란색은 고르신 조건' : ' / 파란색은 가장 많은 구간'}</p>
    <ResponsiveContainer width="100%" height={245}>
      <BarChart data={distribution[dimension]} layout={dimension === 'age' ? 'vertical' : 'horizontal'} margin={{ left: dimension === 'age' ? 35 : 10, right: 20, bottom: 5 }} accessibilityLayer>
        {dimension === 'age'
          ? <><XAxis type="number" tick={TICK} axisLine={false} tickLine={false} tickFormatter={averageLabel} /><YAxis type="category" dataKey="label" width={65} tick={TICK} axisLine={false} tickLine={false} /></>
          : <><XAxis dataKey="label" tick={{ ...TICK, fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={TICK} axisLine={false} tickLine={false} tickFormatter={averageLabel} width={56} /></>}
        <Tooltip formatter={value => Number(value).toLocaleString(undefined, { maximumFractionDigits: 1 })} />
        <Bar dataKey="value" name={distribution.unit} fill={GREY_BAR} radius={dimension === 'age' ? [0, 6, 6, 0] : [6, 6, 0, 0]}>
          {distribution[dimension].map(bin => <Cell key={bin.label} fill={emphasized(dimension).has(bin.label) ? BLUE : GREY_BAR} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
    <details className="chart-data"><summary>분포 수치 보기</summary><table><thead><tr><th>구분</th><th>{distribution.unit}</th><th>분기 구성비 (%)</th></tr></thead><tbody>{distribution[dimension].map(bin => <tr key={bin.label}><td>{bin.label}</td><td>{formatNumber(bin.value)}</td><td>{formatNumber(bin.share_pct)}</td></tr>)}</tbody></table></details>
  </section>)}</div>;
}
