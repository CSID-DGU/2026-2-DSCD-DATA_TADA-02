import {
  Bar, BarChart, CartesianGrid, Cell, ComposedChart, DefaultTooltipContent, Line,
  ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { measure, round, salesTimeline } from '../cafeMetrics';
import type { Distribution } from '../types';

const BLUE = '#3182F6';
const GREY = '#858e9b';
const TICK = { fill: '#6b7684', fontSize: 11 };
const shortQuarter = (value: string) => value.replace(/^20/, '');

export function CafeSalesChart({ timeline, quarter }: { timeline: ReturnType<typeof salesTimeline>; quarter: string }) {
  const { points, forecastQuarters, hasAverageForecast, hasTotalForecast } = timeline;
  const forecastStart = points.some(point => point.quarter === quarter && (point.forecast != null || point.forecastTotal != null))
    ? quarter : forecastQuarters[0];
  const monthlyPoints = points.map(point => ({
    ...point,
    observedTotal: point.observedTotal == null ? null : point.observedTotal / 3,
    forecastTotal: point.forecastTotal == null ? null : point.forecastTotal / 3,
  }));
  return <div className="report-chart">
    <div className="report-chart-header">
      <h3>매출 추세</h3>
      {forecastQuarters.length > 0 && <span>하늘색 배경과 점선은 예측 구간</span>}
    </div>
    <div className="report-chart-axes">
      <span><i aria-hidden="true" />카페 한 곳 월평균 매출 (만 원)</span>
      <span><i aria-hidden="true" />상권 전체 월평균 매출 (억 원)</span>
    </div>
    <ResponsiveContainer width="100%" height={296} minWidth={0}>
      <ComposedChart data={monthlyPoints} margin={{ top: 12, right: 12, bottom: 2, left: 6 }} accessibilityLayer>
        {forecastStart && <ReferenceArea x1={forecastStart} x2={forecastQuarters.at(-1)} yAxisId="average"
          fill="#dcecff" fillOpacity={.8} stroke="none" />}
        <CartesianGrid stroke="#e5e8eb" vertical={false} />
        <XAxis dataKey="quarter" tick={TICK} tickLine={false} axisLine={false} tickFormatter={shortQuarter}
          minTickGap={12} padding={{ left: 6, right: 6 }} />
        <YAxis yAxisId="average" tick={{ ...TICK, fill: BLUE }} tickLine={false} axisLine={false}
          width={58} domain={['auto', 'auto']} tickFormatter={round} />
        <YAxis yAxisId="total" orientation="right" tick={{ ...TICK, fill: GREY }} tickLine={false} axisLine={false}
          width={49} domain={['auto', 'auto']} tickFormatter={round} />
        <Tooltip labelFormatter={value => shortQuarter(String(value))}
          content={props => <DefaultTooltipContent {...props} payload={props.label === quarter
            ? props.payload.filter(item => item.dataKey !== 'forecast' && item.dataKey !== 'forecastTotal') : props.payload} />}
          formatter={(value, name) => [typeof value === 'number' ? round(value) : '자료 없음', name]} />
        <Line yAxisId="total" dataKey="observedTotal" name="전체 월평균 매출 (억 원)" stroke={GREY}
          strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
        <Line yAxisId="average" dataKey="observed" name="카페 한 곳 월평균 매출 (만 원)" stroke={BLUE}
          strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
        {hasTotalForecast && <Line yAxisId="total" dataKey="forecastTotal" name="전체 월평균 매출 예측 (억 원)" stroke={GREY}
          strokeDasharray="5 4" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />}
        {hasAverageForecast && <Line yAxisId="average" dataKey="forecast" name="카페 한 곳 월평균 매출 예측 (만 원)" stroke={BLUE}
          strokeDasharray="5 4" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />}
      </ComposedChart>
    </ResponsiveContainer>
  </div>;
}

export function CafeDemandCharts({ distribution, unit }: { distribution: Distribution; unit: string }) {
  return <div className="report-demand-charts">
    {([
      ['weekday', '요일별 일평균'],
      ['time', '시간대별 분기 합계'],
      ['age', '연령대별 분기 합계'],
    ] as const).map(([dimension, title]) => {
      const bins = distribution[dimension];
      const highest = Math.max(0, ...bins.map(bin => bin.value ?? 0));
      const peak = bins.filter(bin => highest > 0 && bin.value === highest).map(bin => bin.label);
      return <div className={dimension === 'age' ? 'report-chart report-demand-age' : 'report-chart'} key={dimension}>
        <div className="report-chart-header"><h3>{title} <small>({unit})</small></h3>
          {peak.length > 0 && <span>가장 많음 <b>{peak.join(', ')}</b></span>}
        </div>
        {bins.some(bin => bin.value != null) ? <ResponsiveContainer width="100%" height={178} minWidth={0}>
          <BarChart data={bins} margin={{ top: 8, right: 5, left: 5, bottom: 0 }} accessibilityLayer>
            <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} minTickGap={3} />
            <Tooltip formatter={value => measure(typeof value === 'number' ? value : null, unit)} />
            <Bar dataKey="value" name={title} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {bins.map(bin => <Cell key={bin.label} fill={peak.includes(bin.label) ? BLUE : '#e1e5eb'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer> : <p className="muted small">분포 자료가 없어요.</p>}
      </div>;
    })}
  </div>;
}
