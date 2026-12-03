import { useEffect, useRef, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cityPosition, measure, round } from '../cafeMetrics';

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
    const resize = new ResizeObserver(([entry]) => setChartWidth(Math.max(310, Math.floor(entry.contentRect.width))));
    resize.observe(element);
    return () => resize.disconnect();
  }, [hasValues]);
  if (!hasValues) return <p className="notice">서울 분포를 그릴 자료가 없어요.</p>;

  const displayed = markers.filter(mark => mark.value != null).sort((a, b) => a.value! - b.value!);
  const max = Math.max(1, ...values, ...displayed.map(mark => mark.value!));
  const binWidth = max / 20;
  const counts = Array.from({ length: 20 }, () => 0);
  for (const value of values) counts[Math.min(19, Math.floor(value / binWidth))]++;
  const peak = Math.max(...counts, 1);
  const first = 46, last = chartWidth - 14;
  const x = (value: number) => first + value / max * (last - first);
  const labelWidth = Math.min(174, Math.floor((chartWidth - 34) / 2));
  const maxNameLength = Math.floor((labelWidth - 20) / 12);
  const rowEnds: number[] = [];
  let lastMarkerX = -Infinity;
  let markerLevel = 0;
  const labels = displayed.map(mark => {
    const pointX = x(mark.value!);
    const idealLeft = Math.max(6, Math.min(chartWidth - labelWidth - 6, pointX - labelWidth / 2));
    let row = rowEnds.findIndex(end => end <= idealLeft + 64 && end + labelWidth <= chartWidth - 6);
    if (row < 0) row = rowEnds.length;
    const left = Math.max(rowEnds[row] ?? 6, idealLeft);
    rowEnds[row] = left + labelWidth + 8;
    markerLevel = pointX - lastMarkerX < 13 ? markerLevel + 1 : 0;
    lastMarkerX = pointX;
    const characters = Array.from(mark.label);
    const lines = Array.from({ length: Math.ceil(characters.length / maxNameLength) }, (_, index) =>
      characters.slice(index * maxNameLength, (index + 1) * maxNameLength).join(''));
    return { ...mark, pointX, row, left, lines, markerLevel };
  });
  const labelHeight = Math.max(1, ...labels.map(mark => mark.lines.length)) * 15 + 40;
  const markerGap = labels.length ? 23 + Math.max(...labels.map(mark => mark.markerLevel)) * 12 : 0;
  const plotTop = 12 + rowEnds.length * (labelHeight + 8) + markerGap;
  const plotBottom = plotTop + 138;
  const y = (count: number) => plotBottom - count / peak * (plotBottom - plotTop);

  return <div className="cafe-histogram" ref={container}>
    <svg viewBox={`0 0 ${chartWidth} ${plotBottom + 34}`} role="img" aria-label="서울 전체 상권 분포와 후보 위치">
      {[0, Math.round(peak / 2), peak].filter((count, i, all) => all.indexOf(count) === i).map(count =>
        <g key={count}><text textAnchor="end" x={first - 7} y={y(count) + 4}>{round(count)}</text>
          <line x1={first} x2={last} y1={y(count)} y2={y(count)} stroke="#E5E8EB" /></g>)}
      {counts.map((count, i) => <rect key={i} x={x(i * binWidth) + 1} y={y(count)}
        width={(last - first) / counts.length - 2} height={plotBottom - y(count)} rx={2} fill="#DCE6F2">
        <title>{measure(i * binWidth, unit)} ~ {measure((i + 1) * binWidth, unit)}, 상권 {count}곳</title>
      </rect>)}
      {labels.map(mark => {
        const dotY = plotTop - 9 - mark.markerLevel * 12;
        const labelBottom = 5 + mark.row * (labelHeight + 8) + labelHeight;
        const connectorX = Math.max(mark.left + 12, Math.min(mark.left + labelWidth - 12, mark.pointX));
        return <g key={mark.code} fill={mark.color}>
          <line x1={mark.pointX} x2={mark.pointX} y1={dotY} y2={plotBottom} stroke={mark.color} strokeDasharray="4 3" />
          <path d={`M${connectorX} ${labelBottom} L${mark.pointX} ${dotY}`} stroke={mark.color} strokeOpacity={.6} fill="none" />
          <circle cx={mark.pointX} cy={dotY} r={5} stroke="#fff" strokeWidth={1.5} />
        </g>;
      })}
      {labels.map(mark => {
        const top = 5 + mark.row * (labelHeight + 8);
        const valueLabel = measure(mark.value, unit);
        const positionLabel = cityPosition(mark.value, values, lowerIsBetter);
        return <g className="cafe-distribution-label" key={mark.code}>
          <title>{mark.label} {valueLabel} / {positionLabel}</title>
          <rect x={mark.left} y={top} width={labelWidth} height={labelHeight} rx={7} fill="#fff" stroke={mark.color} strokeOpacity={.5} />
          <text x={mark.left + 10} y={top + 17} fill={mark.color} fontWeight={700}>{mark.lines.map((line, i) =>
            <tspan key={i} x={mark.left + 10} dy={i ? 15 : 0}>{line}</tspan>)}</text>
          <text x={mark.left + 10} y={top + labelHeight - 21} fontSize={11}>{valueLabel}</text>
          <text x={mark.left + 10} y={top + labelHeight - 8} fontSize={11}>{positionLabel}</text>
        </g>;
      })}
      {[0, max / 4, max / 2, max * 3 / 4, max].map(value =>
        <text key={value} x={x(value)} y={plotBottom + 23} textAnchor={value === max ? 'end' : 'middle'}>{round(value)}</text>)}
    </svg>
  </div>;
}
