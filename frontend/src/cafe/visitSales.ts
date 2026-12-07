import type { SalesByDayType } from '../types';

export function paymentBenchmark(values: Iterable<{ average_payment_krw: number | null }>) {
  const payments = Array.from(values, row => row.average_payment_krw)
    .filter((value): value is number => value != null && Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  const middle = Math.floor(payments.length / 2);
  const median = payments.length ? (payments[middle] + payments[Math.floor((payments.length - 1) / 2)]) / 2 : null;
  return { payments, median };
}

export function higherSalesDay(data: SalesByDayType | null | undefined) {
  if (!data || data.weekday.sales_share_pct == null || data.weekend.sales_share_pct == null) return null;
  const weekdayRate = data.weekday.sales_share_pct / data.weekday.days;
  const weekendRate = data.weekend.sales_share_pct / data.weekend.days;
  if (weekdayRate > weekendRate * 1.1) return 'weekday';
  if (weekendRate > weekdayRate * 1.1) return 'weekend';
  return 'similar';
}
