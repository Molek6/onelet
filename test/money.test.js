import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromStroops, toStroops } from '../src/money.js';

test('amounts keep every stroop', () => {
  assert.equal(toStroops('750'), 7_500_000_000n);
  assert.equal(toStroops('0.0000001'), 1n);
  assert.equal(fromStroops(toStroops('1234.5')), '1,234.5');
  assert.equal(fromStroops(7_500_000_000n), '750');
});

test('refuses anything that is not a plain amount', () => {
  for (const text of ['', '-5', '1e3', '1.12345678', '1,000']) {
    assert.throws(() => toStroops(text), /Enter an amount/);
  }
});
