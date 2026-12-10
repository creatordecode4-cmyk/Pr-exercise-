import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progress, formatSeconds } from './progress.ts';

test('progress clamps and guards bad input', () => {
  assert.equal(progress(2480, 3000), 2480 / 3000);
  assert.equal(progress(5000, 3000), 1);
  assert.equal(progress(-10, 3000), 0);
  assert.equal(progress(10, 0), 0);
  assert.equal(progress(NaN, 100), 0);
});

test('formatSeconds pads seconds', () => {
  assert.equal(formatSeconds(102), '1:42');
  assert.equal(formatSeconds(5), '0:05');
  assert.equal(formatSeconds(-3), '0:00');
});
