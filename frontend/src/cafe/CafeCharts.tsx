import { useEffect, useRef, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cityPosition, measure, round } from '../cafeMetrics';

export type Series = { key: string; label: string; color: string; dashed?: boolean; axis?: string };
export type Point = { quarter: string } & Record<string, string | number | null>;

export function Timeline({ points, series, units, label, compressScale = false, compact = false }: {
  points: Point[]; series: Series[]; units: Record<string, string>; label: string; compressScale?: boolean; compact?: boolean;
}) {
  if (!series.some(item => points.some(point => typeof point[item.key] === 'number'))) {
    return <p className="notice">표시할 분기 자료가 없어요.</p>;
  }
  const axes = Object.keys(units);
  const values = compressScale ? points.flatMap(point => series.flatMap(({ key }) => {
    const value = point[key];
    return typeof value === 'number' && Number.isFinite(value) ? [value] : [];
  })) : [];
  let domain: [number, number] | undefined;
  let ticks: number[] | undefined;
  if (values.length) {
    const toScale = (value: number) => Math.sign(value) * Math.log1p(Math.abs(value));
    const fromScale = (value: number) => Math.sign(value) * Math.expm1(Math.abs(value));
    const start = toScale(Math.min(...values));
    const end = toScale(Math.max(...values));
    const span = end - start;
    // Leave room inside the plot for the full dots at both extremes.
    const inset = Math.max(span * .06, .025);
    domain = [fromScale(start - inset), fromScale(end + inset)];
    const evenlySpaced = Array.from({ length: 5 }, (_, index) => fromScale(start + span * index / 4));
    ticks = evenlySpaced.filter((value, index) => !evenlySpaced.slice(0, index).some(other => round(other) === round(value)));
  }
  const fitDomain = ([min, max]: readonly [number, number]): [number, number] => {
    const inset = min === max ? Math.max(Math.abs(min) * .02, 1) : (max - min) * .15;
    return [min >= 0 ? Math.max(0, min - inset) : min - inset, max + inset];
  };
  return <div className="recent-trend" role="group" aria-label={label}>
    <ResponsiveContainer width="100%" height={compact ? 164 : 290} minWidth={0}>
      <LineChart data={points} margin={{ top: 16, right: 8, bottom: 5, left: 8 }}>
        <CartesianGrid vertical={false} stroke="#E5E8EB" />
        <XAxis dataKey="quarter" fontSize={12} tickLine={false} tickFormatter={value => value.replace(/^20/, '')} />
        {axes.map((axis, index) => <YAxis key={axis} yAxisId={axis} orientation={index === 0 ? 'left' : 'right'}
          width={compressScale || compact ? 70 : 52} fontSize={11} axisLine={false} tickLine={false} tickFormatter={round}
          scale={compressScale ? 'symlog' : undefined} domain={domain ?? (compact ? fitDomain : undefined)} ticks={ticks}
          tickCount={compact ? 4 : undefined} allowDecimals={!compact || units[axis] !== '곳'} />)}
        <Tooltip formatter={(value, name) => {
          const item = series.find(candidate => candidate.label === name);
          return measure(typeof value === 'number' ? value : null, units[item?.axis ?? axes[0]]);
        }} />
        {!compact && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {series.map(item => <Line key={item.key} yAxisId={item.axis ?? axes[0]} type="linear" dataKey={item.key}
          name={item.label} stroke={item.color} strokeWidth={2.5} strokeDasharray={item.dashed ? '6 5' : undefined}
          dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />)}
      </LineChart>
    </ResponsiveContainer>
  </div>;
}

type HistogramMarker = { code: string; label: string; value: number | null; color: string };

export function Histogram({ values, markers, unit, lowerIsBetter }: {
  values: number[]; markers: HistogramMarker[]; unit: string; lowerIsBetter: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(800);
  const hasValues = values.length > 0;
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const resize = new ResizeObserver(([entry]) => setChartWidth(Math.max(250, Math.floor(entry.contentRect.width))));
    resize.observe(element);
    return () => resize.disconnect();
  }, [hasValues]);
  if (!hasValues) return <p className="notice">서울 분포를 그릴 자료가 없어요.</p>;

  const displayed = markers.filter((mark): mark is HistogramMarker & { value: number } => mark.value != null)
    .sort((a, b) => a.value - b.value);
  const max = Math.max(1, ...values, ...displayed.map(mark => mark.value));
  const binWidth = max / 20;
  const counts = Array.from({ length: 20 }, () => 0);
  for (const value of values) counts[Math.min(19, Math.floor(value / binWidth))]++;
  const peak = Math.max(...counts, 1);
  const first = 46, last = chartWidth - 14;
  const x = (value: number) => first + value / max * (last - first);
  const plotTop = 51;
  let lastMarkerX = -Infinity;
  let markerLevel = 0;
  const labels = displayed.map(mark => {
    const pointX = x(mark.value);
    markerLevel = pointX - lastMarkerX < 13 ? markerLevel + 1 : 0;
    lastMarkerX = pointX;
    return {
      ...mark, pointX, pointY: plotTop - 7 - markerLevel * 9,
      valueLabel: measure(mark.value, unit), positionLabel: cityPosition(mark.value, values, lowerIsBetter),
    };
  });
  const plotBottom = plotTop + 138;
  const y = (count: number) => plotBottom - count / peak * (plotBottom - plotTop);

  return <div className="cafe-histogram" ref={container}>
    {labels.length > 0 && <ul className="cafe-distribution-labels" aria-label="후보 상권 값과 서울 순위">
      {labels.map(mark => <li key={mark.code} className="cafe-distribution-label">
        <strong><span aria-hidden="true" style={{ backgroundColor: mark.color }} />{mark.label}</strong>
        <small>{mark.valueLabel} / {mark.positionLabel}</small>
      </li>)}
    </ul>}
    <svg viewBox={`0 0 ${chartWidth} ${plotBottom + 34}`} role="img" aria-label="서울 전체 상권 분포와 후보 위치">
      {[0, Math.round(peak / 2), peak].filter((count, i, all) => all.indexOf(count) === i).map(count =>
        <g key={count}><text textAnchor="end" x={first - 7} y={y(count) + 4}>{round(count)}</text>
          <line x1={first} x2={last} y1={y(count)} y2={y(count)} stroke="#E5E8EB" /></g>)}
      {counts.map((count, i) => <rect key={i} x={x(i * binWidth) + 1} y={y(count)}
        width={(last - first) / counts.length - 2} height={plotBottom - y(count)} rx={2} fill="#DCE6F2">
        <title>{measure(i * binWidth, unit)} ~ {measure((i + 1) * binWidth, unit)}, 상권 {count}곳</title>
      </rect>)}
      {labels.map(mark => <g className="cafe-distribution-marker" key={mark.code} fill={mark.color}>
        <title>{mark.label} {mark.valueLabel} / {mark.positionLabel}</title>
        <line x1={mark.pointX} x2={mark.pointX} y1={mark.pointY} y2={plotBottom} stroke={mark.color} strokeDasharray="4 3" />
        <circle cx={mark.pointX} cy={mark.pointY} r={5} stroke="#fff" strokeWidth={1.5} />
      </g>)}
      {[0, max / 4, max / 2, max * 3 / 4, max].map(value =>
        <text key={value} x={x(value)} y={plotBottom + 23} textAnchor={value === max ? 'end' : 'middle'}>{round(value)}</text>)}
    </svg>
  </div>;
}
