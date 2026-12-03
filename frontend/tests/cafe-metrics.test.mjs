import assert from 'node:assert/strict';
import test from 'node:test';
import { cityPosition, metricValue, offsetQuarter, rentSummary } from '../src/cafeMetrics.ts';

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
