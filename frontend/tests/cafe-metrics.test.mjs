import assert from 'node:assert/strict';
import test from 'node:test';
import { cityPosition, forecastStoreCounts, metricValue, offsetQuarter, rentSummary, salesTimeline } from '../src/cafeMetrics.ts';

test('comparison converts quarterly sales and payments to monthly and daily per-store values', () => {
  const observation = { average_sales_krw: 9_000_000, transaction_count: 1_820, store_count: 2 };
  assert.equal(metricValue('sales', observation, '2024Q1'), 300);
  assert.equal(metricValue('demand', observation, '2024Q1'), 10);
  assert.equal(metricValue('competition', observation, '2024Q1'), 2);
  assert.equal(metricValue('demand', { ...observation, transaction_count: null }, '2024Q1'), null);
  assert.equal(offsetQuarter('2026Q2', -3), '2025Q3');
  assert.equal(cityPosition(10, [10, 10, 5, 2]), '상위 25%');
  assert.equal(cityPosition(10, [10, 10, 5, 2], true), '적은 순 상위 75%');
  assert.equal(cityPosition(2, [10, 10, 5, 2], true), '적은 순 상위 25%');
});

test('rent uses per-ad rates, excludes known unit errors, and preserves valid zero deposits', () => {
  const listings = [
    { id: '1', source_url: 'https://example.com/1', area_m2: 10, monthly_rent_krw: 200_000, deposit_krw: 0 },
    { id: 'duplicate', source_url: 'https://example.com/1', area_m2: 10, monthly_rent_krw: 200_000, deposit_krw: 0 },
    { id: '2', source_url: null, area_m2: 20, monthly_rent_krw: 600_000, deposit_krw: 12_000_000 },
    { id: '3', source_url: null, area_m2: null, monthly_rent_krw: 700_000, deposit_krw: 6_000_000 },
    { id: '4', source_url: null, area_m2: 20, monthly_rent_krw: 400_000_000_000, deposit_krw: null },
  ];
  const summary = rentSummary(listings);
  assert.equal(summary.count, 4);
  assert.equal(summary.sampleCount, 2);
  assert.equal(summary.averageDeposit, 6_000_000);
  assert.equal(summary.averageTenPyeong, 25_000 * 33.05785);
  assert.equal(summary.medianTenPyeong, null);
});

test('sales timeline hides forecasts without actuals and expands history when the last actual is older than two years', () => {
  const quarter = '2026Q2';
  const observed = (quarter, average_sales_krw) => ({ quarter, average_sales_krw });
  const history = [observed('2021Q2', 3_000_000), observed('2024Q2', 6_000_000), observed(quarter, null)];
  const forecast = { points: [observed('2026Q3', 9_000_000), observed('2026Q4', 12_000_000)] };
  const makeTimeline = (observations, projection = forecast) => salesTimeline({ meta: { quarter }, observations, forecast: projection });

  const noActuals = makeTimeline(history.map(({ quarter }) => observed(quarter, null)));
  assert.equal(noActuals.latestObserved, undefined);
  assert.deepEqual(noActuals.forecastQuarters, []);

  const olderActuals = makeTimeline(history);
  assert.equal(olderActuals.showFullHistory, true);
  assert.equal(olderActuals.points[0].quarter, '2021Q2');
  assert.equal(olderActuals.latestObserved.quarter, '2024Q2');
  assert.equal(olderActuals.points.find(point => point.quarter === quarter).forecast, null);
  assert.deepEqual(olderActuals.forecastQuarters, ['2026Q3', '2026Q4']);

  const atTwoYearBoundary = makeTimeline([...history, observed('2024Q3', 0)]);
  assert.equal(atTwoYearBoundary.showFullHistory, false);
  assert.equal(atTwoYearBoundary.latestObserved.observed, 0);
  assert.equal(atTwoYearBoundary.points.some(point => point.quarter === '2021Q2'), false);

  const currentActuals = makeTimeline([observed(quarter, 9_000_000)], {
    points: [observed('2026Q3', null), observed('2026Q4', 12_000_000)],
  });
  assert.deepEqual(currentActuals.points.map(point => point.forecast), [300, null, 400]);

  const totalOnly = salesTimeline({
    meta: { quarter },
    observations: [{ ...observed(quarter, null), total_sales_krw: 500_000_000 }],
    forecast: { points: [{ ...observed('2026Q3', 9_000_000), total_sales_krw: 600_000_000 }] },
  });
  assert.equal(totalOnly.hasAverageForecast, false);
  assert.equal(totalOnly.hasTotalForecast, true);
  assert.deepEqual(totalOnly.points.map(point => point.forecastTotal), [5, 6]);
});

test('store forecast restores the count from the matching year or the live sales ratio', () => {
  const detail = {
    meta: { quarter: '2026Q2', data_mode: 'supabase' },
    observations: [{ quarter: '2025Q3', store_count: 80 }],
    forecast: { points: [
      { quarter: '2026Q3', stores_yoy_pct: 25, total_sales_krw: null, average_sales_krw: null },
      { quarter: '2026Q4', stores_yoy_pct: null, total_sales_krw: 210_000_000, average_sales_krw: 3_000_000 },
      { quarter: '2027Q1', stores_yoy_pct: 5, total_sales_krw: 250_000_000, average_sales_krw: 5_000_000 },
    ] },
  };
  assert.deepEqual([...forecastStoreCounts(detail)], [['2026Q3', 100], ['2026Q4', 70]]);
  assert.deepEqual([...forecastStoreCounts({ ...detail, meta: { ...detail.meta, data_mode: 'demo' } })], [['2026Q3', 100]]);
});
