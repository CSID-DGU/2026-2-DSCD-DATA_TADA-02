import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { measure, round } from '../cafeMetrics';

export type Series = { key: string; label: string; color: string; dashed?: boolean; axis?: string };
export type Point = { quarter: string } & Record<string, string | number | null>;

export function Timeline({ points, series, units, label }: {
  points: Point[]; series: Series[]; units: Record<string, string>; label: string;
}) {
  if (!series.some(item => points.some(point => typeof point[item.key] === 'number'))) {
    return <p className="notice">표시할 분기 자료가 없어요.</p>;
  }
  const axes = Object.keys(units);
  return <div className="recent-trend" role="group" aria-label={label}>
    <ResponsiveContainer width="100%" height={290} minWidth={0}>
      <LineChart data={points} margin={{ top: 16, right: 8, bottom: 5, left: 8 }}>
        <CartesianGrid vertical={false} stroke="#E5E8EB" />
        <XAxis dataKey="quarter" fontSize={12} tickLine={false} tickFormatter={value => value.replace(/^20/, '')} />
        {axes.map((axis, index) => <YAxis key={axis} yAxisId={axis} orientation={index === 0 ? 'left' : 'right'}
          width={52} fontSize={11} axisLine={false} tickLine={false} tickFormatter={round} />)}
        <Tooltip formatter={(value, name) => {
          const item = series.find(candidate => candidate.label === name);
          return measure(typeof value === 'number' ? value : null, units[item?.axis ?? axes[0]]);
        }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {series.map(item => <Line key={item.key} yAxisId={item.axis ?? axes[0]} type="linear" dataKey={item.key}
          name={item.label} stroke={item.color} strokeWidth={2.5} strokeDasharray={item.dashed ? '6 5' : undefined}
          dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />)}
      </LineChart>
    </ResponsiveContainer>
  </div>;
}

export function Histogram({ values, markers, unit }: {
  values: number[]; markers: { label: string; value: number | null; color: string }[]; unit: string;
}) {
  if (!values.length) return <p className="notice">서울 분포를 그릴 자료가 없어요.</p>;
  const max = Math.max(...values, 1);
  const width = max / 20;
  const counts = Array.from({ length: 20 }, () => 0);
  for (const value of values) counts[Math.min(19, Math.floor(value / width))]++;
  const peak = Math.max(...counts, 1);
  const first = 55, last = 780;
  const x = (value: number) => first + value / max * (last - first);
  const y = (count: number) => 151 - count / peak * 111;
  return <div className="cafe-histogram">
    <svg viewBox="0 0 800 187" role="img" aria-label="서울 전체 상권 분포와 후보 위치">
      {[0, Math.round(peak / 2), peak].filter((count, i, all) => all.indexOf(count) === i).map(count =>
        <g key={count}><text textAnchor="end" x={first - 7} y={y(count) + 4}>{round(count)}</text>
          <line x1={first} x2={last} y1={y(count)} y2={y(count)} stroke="#E5E8EB" /></g>)}
      {counts.map((count, i) => <rect key={i} x={x(i * width) + 1} y={y(count)}
        width={(last - first) / counts.length - 2} height={151 - y(count)} rx={2} fill="#DCE6F2">
        <title>{measure(i * width, unit)} ~ {measure((i + 1) * width, unit)}, 상권 {count}곳</title>
      </rect>)}
      {markers.map((mark, i) => mark.value == null ? null : <g key={mark.label} fill={mark.color}>
        <line x1={x(mark.value)} x2={x(mark.value)} y1={39 - i * 7} y2={151} stroke={mark.color} strokeDasharray="4 3" />
        <circle cx={x(mark.value)} cy={39 - i * 7} r={6}><title>{mark.label} {measure(mark.value, unit)}</title></circle>
      </g>)}
      {[0, max / 4, max / 2, max * 3 / 4, max].map(value =>
        <text key={value} x={x(value)} y={173} textAnchor={value === max ? 'end' : 'middle'}>{round(value)}</text>)}
    </svg>
    <div className="cafe-chart-key">{markers.map(mark => <span key={mark.label} style={{ color: mark.color }}>
      <b>{mark.label}</b> {measure(mark.value, unit)}</span>)}</div>
  </div>;
}
