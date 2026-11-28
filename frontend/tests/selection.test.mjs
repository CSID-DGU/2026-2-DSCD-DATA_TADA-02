import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleCandidate } from '../src/selection.mjs';

const five = ['a', 'b', 'c', 'd', 'e'];

test('fifth selection is accepted and sixth is rejected until a candidate is removed', () => {
  const four = five.slice(0, 4);
  const selected = toggleCandidate(four, 'e');
  assert.deepEqual(selected, five);
  assert.throws(() => toggleCandidate(selected, 'f'), /최대 5개/);
  assert.deepEqual(toggleCandidate(toggleCandidate(selected, 'b'), 'f'), ['a', 'c', 'd', 'e', 'f']);
  assert.deepEqual(four, ['a', 'b', 'c', 'd']);
});
