import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, diagnoseSteps, parseState, PYEONG_M2, serializeState, toggleConcern } from '../src/concerns.mjs';
import { concernInsight, cautions, fieldChecklist, quarterDays, ranker, screenAreas, totalScore } from '../src/matching.mjs';

const area = (code, overrides = {}) => ({
  area_code: code, store_count: 10, average_sales_krw: 30_000_000, average_sales_yoy_pct: 0, sales_yoy_pct: 0, stores_yoy_pct: 0,
  transactions_per_store: 3000, competition_type: '시장확장형', closed_store_count: 1, worker_count: 1000, resident_count: 1000,
  transaction_shares: { age: [5, 20, 30, 20, 15, 10], time: [1, 20, 30, 20, 20, 9], weekday: [14, 14, 14, 14, 14, 15, 15] },
  forecast_average_sales_change_pct: 1, rent_sample_count: 5, rent_per_m2_krw: 50_000, ...overrides,
});
const profile = overrides => ({ ...DEFAULT_PROFILE, ...overrides });
const districts = new Map([['a', '강남구'], ['b', '강남구'], ['c', '마포구'], ['d', '마포구'], ['small', '마포구']]);

test('percentiles share ties and ignore missing values', () => {
  const rank = ranker([10, 20, 20, null, 40]);
  assert.equal(rank(10), 12.5);
  assert.equal(rank(20), 50);
  assert.equal(rank(40), 87.5);
  assert.equal(rank(null), null);
});

test('areas with fewer than three cafes are excluded and districts filter after Seoul-wide percentiles', () => {
  const items = [
    area('a', { average_sales_krw: 10_000_000 }), area('b', { average_sales_krw: 20_000_000 }),
    area('c', { average_sales_krw: 30_000_000 }), area('d', { average_sales_krw: 40_000_000 }),
    area('small', { store_count: 2, average_sales_krw: 99_000_000 }),
  ];
  const all = screenAreas(items, profile({ concerns: ['sales'] }), districts);
  assert.equal(all.poolSize, 4);
  assert.equal(all.excludedCount, 1);
  assert.deepEqual(all.ranked.map(r => r.code), ['d', 'c', 'b', 'a']);
  const mapo = screenAreas(items, profile({ concerns: ['sales'], districts: ['마포구'] }), districts);
  assert.deepEqual(mapo.ranked.map(r => r.code), ['d', 'c']);
  assert.equal(mapo.ranked[0].percentiles.averageSales, all.byCode.get('d').percentiles.averageSales);
});

test('picked areas narrow only their own district and keep Seoul-wide percentiles', () => {
  const items = [
    area('a', { average_sales_krw: 10_000_000 }), area('b', { average_sales_krw: 20_000_000 }),
    area('c', { average_sales_krw: 30_000_000 }), area('d', { average_sales_krw: 40_000_000 }),
    area('small', { store_count: 2 }),
  ];
  const mixed = screenAreas(items, profile({ concerns: ['sales'], districts: ['강남구', '마포구'], areas: ['c'] }), districts);
  assert.deepEqual(mixed.ranked.map(r => r.code), ['c', 'b', 'a']);
  assert.equal(mixed.ranked[0].percentiles.averageSales, 62.5);
  const stale = screenAreas(items, profile({ concerns: ['sales'], districts: ['마포구'], areas: ['a'] }), districts);
  assert.deepEqual(stale.ranked.map(r => r.code), ['d', 'c']);
});

test('missing rent data is never scored as zero and follows areas that have it when rent is the first concern', () => {
  const items = [
    area('a', { rent_sample_count: 2, average_sales_krw: 90_000_000 }),
    area('b', { rent_per_m2_krw: 80_000 }), area('c', { rent_per_m2_krw: 40_000 }),
  ];
  const { ranked, byCode } = screenAreas(items, profile({ concerns: ['rent', 'sales'] }), districts);
  assert.equal(byCode.get('a').scores.rent, null);
  assert.deepEqual(ranked.map(r => r.code), ['c', 'b', 'a']);
  const insight = concernInsight('rent', byCode.get('a'), profile({ concerns: ['rent'] }), '2026Q2');
  assert.equal(insight.value, '자료 부족');
  assert.ok(cautions(byCode.get('a'), profile({ concerns: ['rent'] })).some(text => text.includes('임대 매물 자료가 부족')));
});

test('priority weights are 3:2:1 and unanswered concerns average all five equally', () => {
  const scores = { sales: 90, competition: 60, demand: 30, rent: null, outlook: 0 };
  assert.equal(totalScore(scores, ['sales', 'competition', 'demand']), (90 * 3 + 60 * 2 + 30) / 6);
  assert.equal(totalScore(scores, ['rent', 'sales']), 90);
  assert.equal(totalScore(scores, []), (90 + 60 + 30 + 0) / 4);
});

test('rent estimate follows the existing same-area calculation and flags the budget', () => {
  const items = [area('a'), area('b', { rent_per_m2_krw: 100_000 })];
  const chosen = profile({ concerns: ['rent'], pyeong: 20, rentCap: 300 });
  const result = screenAreas(items, chosen, districts).byCode.get('b');
  assert.equal(result.values.monthlyRent, 100_000 * 20 * PYEONG_M2);
  assert.equal(result.values.rentRatio, result.values.monthlyRent / (30_000_000 / 3) * 100);
  assert.match(concernInsight('rent', result, chosen, '2026Q2').text, /예산 300만 원보다 높아요/);
});

test('customer conditions use the selected transaction shares and population', () => {
  const items = [
    area('a', { transaction_shares: { age: [0, 40, 40, 10, 5, 5], time: [0, 10, 50, 20, 15, 5], weekday: [15, 15, 15, 15, 15, 12, 13] }, worker_count: 9000 }),
    area('b', { transaction_shares: { age: [0, 10, 10, 30, 30, 20], time: [0, 10, 10, 30, 40, 10], weekday: [10, 10, 10, 10, 10, 25, 25] }, worker_count: 100 }),
  ];
  const chosen = profile({ concerns: ['demand'], ages: [1, 2], times: [2], people: 'workers' });
  const { ranked } = screenAreas(items, chosen, districts);
  assert.equal(ranked[0].code, 'a');
  assert.equal(ranked[0].values.ageShare, 80);
  assert.match(concernInsight('demand', ranked[0], chosen, '2026Q2').text, /20대·30대 결제 비중 80%/);
});

test('quarter days are counted from the calendar', () => {
  assert.equal(quarterDays('2026Q2'), 91);
  assert.equal(quarterDays('2024Q1'), 91);
  assert.equal(quarterDays('2026Q1'), 90);
});

test('concern selection keeps press order and stops at three', () => {
  let concerns = [];
  for (const key of ['rent', 'sales', 'demand', 'outlook']) concerns = toggleConcern(concerns, key);
  assert.deepEqual(concerns, ['rent', 'sales', 'demand']);
  assert.deepEqual(toggleConcern(concerns, 'sales'), ['rent', 'demand']);
  assert.deepEqual(diagnoseSteps(profile({ concerns })), ['concerns', 'region', 'customers', 'budget']);
  assert.deepEqual(diagnoseSteps(profile({ concerns: ['sales'] })), ['concerns', 'region']);
});

test('URL state round-trips and drops invalid values', () => {
  const state = { view: 'results', step: 'concerns', picks: ['3120052'], area: '',
    profile: profile({ concerns: ['rent', 'sales'], districts: ['마포구'], areas: ['3120052', '3120053'], ages: [2], times: [2, 4], days: 'weekday', people: 'workers', pyeong: 15, rentCap: 250 }) };
  assert.deepEqual(parseState(serializeState(state)), state);
  const parsed = parseState('#v=nope&c=sales,bogus,sales&a=9,1&t=0,2&w=x&py=-3');
  assert.equal(parsed.view, 'start');
  assert.deepEqual(parsed.profile.concerns, ['sales']);
  assert.deepEqual(parsed.profile.ages, [1]);
  assert.deepEqual(parsed.profile.times, [2]);
  assert.equal(parsed.profile.days, 'any');
  assert.equal(parsed.profile.pyeong, 20);
});

test('field checklist points to the busiest time and collected listings', () => {
  const bins = (labels, values) => labels.map((label, i) => ({ label, value: values[i], share_pct: null }));
  const detail = {
    demand: { transactions: { weekday: bins([...'월화수목금토일'], [1, 2, 3, 4, 9, 5, 5]),
      time: bins(['00~06시', '06~11시', '11~14시', '14~17시', '17~21시', '21~24시'], [0, 5, 9, 6, 4, 1]) } },
    rentals: [{}, {}],
    stores: [{ menu: [{ name: '아메리카노', price_krw: 3000 }] }, { menu: [{ name: '아이스 아메리카노', price_krw: 4500 }] }],
  };
  const items = fieldChecklist(detail, undefined, profile({}));
  assert.match(items[0], /금요일 11~14시/);
  assert.ok(items.some(text => text.includes('임대 매물 2건')));
  assert.ok(items.some(text => text.includes('3,000~4,500원')));
});
