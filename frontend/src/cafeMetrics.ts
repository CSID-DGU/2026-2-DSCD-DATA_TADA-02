import { PYEONG_M2 } from './concerns.mjs';
import type { Detail, Metrics, Observation, Rental } from './types';

export const METRICS = {
  sales: { label: '매출', title: '매출이 충분히 나올까?', description: '카페 한 곳이 한 달에 버는 평균 매출을 봐요.', unit: '만 원', basis: '카페 한 곳 월평균 매출', lowerIsBetter: false },
  demand: { label: '손님', title: '손님이 꾸준히 있을까?', description: '카페 한 곳에서 하루에 일어나는 결제 수를 봐요.', unit: '건', basis: '카페 한 곳 하루 평균 결제 건수', lowerIsBetter: false },
  competition: { label: '카페 수', title: '이 상권에 카페가 많을까?', description: '상권에 이미 카페가 몇 곳 있는지 살펴봐요.', unit: '곳', basis: '상권 안 카페 수', lowerIsBetter: true },
} as const;

export type Concern = keyof typeof METRICS;
export const CONCERNS: Concern[] = ['sales', 'demand', 'competition'];
export const CHART_COLORS = ['#3182F6', '#D27628', '#18845D', '#8754D3', '#D54855'];
export const MISSING = '자료 없음';

export const round = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
export const measure = (value: number | null | undefined, unit: string) => value == null ? MISSING : `${round(value)}${unit ? ` ${unit}` : ''}`;
export const money = (won: number | null | undefined) => measure(won == null ? null : won / 10_000, '만 원');
export const percent = (value: number | null | undefined) => value == null ? MISSING : `${value > 0 ? '+' : ''}${round(value)}%`;
export const quarterLabel = (quarter: string) => `${quarter.slice(0, 4)}년 ${quarter.slice(-1)}분기`;

export function offsetQuarter(quarter: string, offset: number) {
  const index = Number(quarter.slice(0, 4)) * 4 + Number(quarter.slice(-1)) - 1 + offset;
  return `${Math.floor(index / 4)}Q${index % 4 + 1}`;
}

export function daysInQuarter(quarter: string) {
  const year = Number(quarter.slice(0, 4));
  const month = 3 * (Number(quarter.slice(-1)) - 1);
  return (Date.UTC(year, month + 3, 1) - Date.UTC(year, month, 1)) / 86_400_000;
}

export function metricValue(metric: Concern, row: Metrics | Observation | null | undefined, quarter: string) {
  if (!row) return null;
  if (metric === 'competition') return row.store_count;
  if (metric === 'sales') return row.average_sales_krw == null ? null : row.average_sales_krw / 30_000;
  return row.store_count > 0 && row.transaction_count != null
    ? row.transaction_count / row.store_count / daysInQuarter(quarter)
    : null;
}

export function salesTimeline({ meta, observations, forecast }: Pick<Detail, 'meta' | 'observations' | 'forecast'>, forceFullHistory = false) {
  const { quarter } = meta;
  const history = observations.filter(item => item.quarter <= quarter)
    .map(item => ({
      quarter: item.quarter,
      observed: metricValue('sales', item, item.quarter),
      observedTotal: item.total_sales_krw == null ? null : item.total_sales_krw / 100_000_000,
    }))
    .sort((first, second) => first.quarter.localeCompare(second.quarter));
  const latestObserved = history.filter(point => point.observed != null || point.observedTotal != null).at(-1);
  const showFullHistory = latestObserved != null && latestObserved.quarter < offsetQuarter(quarter, -7);
  const displayed = forceFullHistory || showFullHistory
    ? history : history.filter(point => point.quarter >= offsetQuarter(quarter, -11));

  const hasAverage = history.some(point => point.observed != null);
  const hasTotal = history.some(point => point.observedTotal != null);
  const nextQuarters = [offsetQuarter(quarter, 1), offsetQuarter(quarter, 2)];
  const future = nextQuarters.map(forecastQuarter => {
    const point = forecast?.points.find(item => item.quarter === forecastQuarter);
    return {
      quarter: forecastQuarter, observed: null, observedTotal: null,
      forecast: hasAverage && point?.average_sales_krw != null ? point.average_sales_krw / 30_000 : null,
      forecastTotal: hasTotal && point?.total_sales_krw != null ? point.total_sales_krw / 100_000_000 : null,
    };
  });
  const hasAverageForecast = future.some(point => point.forecast != null);
  const hasTotalForecast = future.some(point => point.forecastTotal != null);
  const forecastQuarters = future.filter(point => point.forecast != null || point.forecastTotal != null)
    .map(point => point.quarter);
  const points = displayed.map(point => ({
    ...point,
    forecast: hasAverageForecast && point.quarter === quarter ? point.observed : null,
    forecastTotal: hasTotalForecast && point.quarter === quarter ? point.observedTotal : null,
  }));
  points.push(...future.filter(point => point.quarter <= (forecastQuarters.at(-1) ?? '')));

  return { points, latestObserved, showFullHistory, forecastQuarters, hasAverageForecast, hasTotalForecast };
}

export function forecastStoreCounts({ meta, observations, forecast }: Pick<Detail, 'meta' | 'observations' | 'forecast'>) {
  const priorCounts = new Map(observations.filter(row => row.quarter <= meta.quarter).map(row => [row.quarter, row.store_count]));
  return new Map([offsetQuarter(meta.quarter, 1), offsetQuarter(meta.quarter, 2)].flatMap(quarter => {
    const point = forecast?.points.find(item => item.quarter === quarter);
    if (!point) return [];
    const prior = priorCounts.get(offsetQuarter(quarter, -4));
    if (prior != null && prior > 0 && point.stores_yoy_pct != null) {
      const estimate = prior * (1 + point.stores_yoy_pct / 100);
      if (Number.isFinite(estimate) && estimate >= 0) return [[quarter, estimate] as const];
    }
    // Live per-cafe sales comes from total forecast sales divided by forecast store count.
    if (meta.data_mode === 'supabase' && point.total_sales_krw != null && point.average_sales_krw != null && point.average_sales_krw > 0) {
      return [[quarter, point.total_sales_krw / point.average_sales_krw] as const];
    }
    return [];
  }));
}

export function cityPosition(value: number | null, values: number[], lowerIsBetter = false) {
  if (value == null || !values.length) return MISSING;
  const ahead = values.filter(candidate => lowerIsBetter ? candidate < value : candidate > value).length;
  const percentile = Math.max(1, Math.ceil((ahead + 1) / values.length * 100));
  return `${lowerIsBetter ? '적은 순 ' : ''}상위 ${percentile}%`;
}

export function percentChange(value: number | null, past: number | null) {
  return value == null || past == null || past <= 0 ? null : (value / past - 1) * 100;
}

const TEN_PYEONG_M2 = PYEONG_M2 * 10;
const MONTHLY_RENT_UNIT_ERROR = 100_000_000;

export function usableMonthlyRent(won: number | null): won is number {
  return won != null && won > 0 && won < MONTHLY_RENT_UNIT_ERROR;
}

export function rentSummary(rentals: Rental[]) {
  // Count each published ad once. Separate ads may still describe the same space.
  const distinct = [...new Map(rentals.map(item => [item.source_url ?? item.id, item])).values()];
  const samples = distinct.flatMap(item => {
    const rent = item.monthly_rent_krw;
    return usableMonthlyRent(rent) && item.area_m2 && item.area_m2 > 0 ? [rent / item.area_m2] : [];
  }).sort((a, b) => a - b);
  const deposits = distinct.flatMap(item => item.deposit_krw != null && item.deposit_krw >= 0 ? [item.deposit_krw] : []);
  const mean = (values: number[]) => values.reduce((total, item) => total + item, 0) / values.length;
  const middle = Math.floor(samples.length / 2);
  const median = samples.length % 2 ? samples[middle] : (samples[middle - 1] + samples[middle]) / 2;
  return {
    count: distinct.length,
    sampleCount: samples.length,
    averageDeposit: deposits.length ? mean(deposits) : null,
    averageTenPyeong: samples.length ? mean(samples) * TEN_PYEONG_M2 : null,
    medianPerM2: samples.length ? median : null,
    medianTenPyeong: samples.length >= 3 ? median * TEN_PYEONG_M2 : null,
  };
}
