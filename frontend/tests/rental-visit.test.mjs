import assert from 'node:assert/strict';
import test from 'node:test';
import { cafesAlongRoute } from '../src/cafe/visitGeometry.ts';
import { higherSalesDay, paymentBenchmark } from '../src/cafe/visitSales.ts';

test('visit guidance compares average daily sales across groups with different day counts', () => {
  const split = (weekday, weekend) => ({
    weekday: { days: 65, sales_share_pct: weekday }, weekend: { days: 26, sales_share_pct: weekend },
  });
  assert.equal(higherSalesDay(split(66, 34)), 'weekend');
  assert.equal(higherSalesDay(split(83, 17)), 'weekday');
  assert.equal(higherSalesDay(split(73, 27)), 'similar');
  assert.equal(higherSalesDay(split(75, null)), null);
});

test('payment benchmark counts eligible areas equally and excludes missing payments', () => {
  const values = [9000, null, 0, 11000, 1000, 7000];
  assert.deepEqual(paymentBenchmark(values.map(average_payment_krw => ({ average_payment_krw }))), {
    median: 8000, payments: [1000, 7000, 9000, 11000],
  });
});

test('cafes within the path corridor are sorted from the departure point, not from the rental', () => {
  const first = { latitude: 37.5002, longitude: 127.00012 };
  const last = { latitude: 37.5007, longitude: 127.00005 };
  const offRoute = { latitude: 37.5005, longitude: 127.001 };
  const path = [[37.5, 127], [37.5, 127], [37.501, 127]];
  assert.deepEqual(cafesAlongRoute([last, offRoute, first], path).map(item => item.cafe), [first, last]);
  assert.deepEqual(cafesAlongRoute([last, offRoute, first], path.toReversed()).map(item => item.cafe), [last, first]);
});
