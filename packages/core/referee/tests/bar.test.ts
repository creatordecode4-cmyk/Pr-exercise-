// Rep bar: angle -> 0..100, depth tick, missing landmarks. Synthetic frames (fixtures/generate.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barScale, createRepBar, plank, pullup, pushup, requiredDepth, squat, toPercent, wallPushup, dip, type Frame } from '../index.ts';
import { pushupSet } from './fixtures/generate.ts';

test('toPercent: linear, clamped, junk in -> NaN', () => {
  assert.equal(toPercent(160, 70, 160), 100);
  assert.equal(toPercent(70, 70, 160), 0);
  assert.equal(toPercent(115, 70, 160), 50);
  assert.equal(toPercent(200, 70, 160), 100, 'over-extended clamps to 100');
  assert.equal(toPercent(10, 70, 160), 0, 'deeper than the bar clamps to 0');
  assert.ok(Number.isNaN(toPercent(NaN, 70, 160)));
  assert.ok(Number.isNaN(toPercent(Infinity, 70, 160)));
  assert.ok(Number.isNaN(toPercent(100, 160, 160)), 'empty range');
  assert.ok(Number.isNaN(toPercent(100, 160, 70)), 'reversed range');
});

test('required depth: the depth fault on the primary angle, else the counter bottom', () => {
  assert.equal(requiredDepth(pushup), 100, 'push-up: elbow must reach 100° to count');
  assert.equal(requiredDepth(wallPushup), 100);
  assert.equal(requiredDepth(dip), 105);
  assert.equal(requiredDepth(squat), squat.primary.bottom, 'squat depth is judged on hip height');
  assert.equal(requiredDepth(pullup), pullup.primary.bottom);
});

test('push-up scale: 100 at lockout, tick where a rep starts to count', () => {
  const s = barScale(pushup); // low = min(100, 100) - 20 = 80, high = 150
  assert.deepEqual(s, { low: 80, high: 150, tick: 29 });
  assert.ok(s.tick > 0 && s.tick < 100);
});

test('bar follows a real rep: high at the top, below the tick at the bottom, back up', () => {
  const bar = createRepBar(pushup);
  const vals = pushupSet([{ bottom: 80 }], 2).map((f) => bar.push(f)!.value);
  const tick = bar.scale!.tick;
  assert.ok(vals[0] >= 95, `starts locked out: ${vals[0]}`);
  assert.ok(Math.min(...vals) <= tick, `goes past the depth tick: ${Math.min(...vals)} vs ${tick}`);
  assert.ok(vals.at(-1)! >= 95, 'ends locked out');
  assert.ok(vals.every((v) => v >= 0 && v <= 100));
  // a half rep never reaches the tick, so the user can see why it won't count
  const half = createRepBar(pushup);
  const hv = pushupSet([{ bottom: 125 }], 2).map((f) => half.push(f)!.value);
  assert.ok(Math.min(...hv) > tick, `half rep stays above the tick: ${Math.min(...hv)}`);
});

test('missing or low-confidence landmarks -> null (bar dims, no guess); hold exercises have no bar', () => {
  const bar = createRepBar(pushup);
  const empty: Frame = { t: 0, j: {} };
  assert.equal(bar.push(empty), null);
  const f = pushupSet([{ bottom: 80 }], 2)[0];
  const noWrist: Frame = { t: 1, j: { ...f.j, left_wrist: undefined, right_wrist: undefined } };
  assert.equal(bar.push(noWrist), null);
  const blurry: Frame = { t: 2, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, [l![0], l![1], l![2], 0.2]])) };
  assert.equal(bar.push(blurry), null);
  assert.equal(createRepBar(plank).scale, null);
  assert.equal(createRepBar(plank).push(f), null);
});
