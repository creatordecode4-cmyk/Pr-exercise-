import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { msPercentiles, TASKS_VISION_VERSION } from './modelStats.ts';

test('model time median and p95', () => {
  assert.deepEqual(msPercentiles([]), [0, 0]);
  const xs = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.deepEqual(msPercentiles(xs), [51, 96]);
});

test('the shown library version matches the installed one', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['@mediapipe/tasks-vision'].replace(/^[\^~]/, ''), TASKS_VISION_VERSION);
});
