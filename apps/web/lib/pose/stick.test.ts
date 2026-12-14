import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStick, DRAW_FULL_VISIBILITY, DRAW_MIN_ALPHA, DRAW_MIN_VISIBILITY, fitProject, STICK_FORGET_MS, STICK_SMOOTHING, stickAlphas, updateStick } from './stick.ts';

const frame = (t: number, x: number, vis = 0.9) => ({ t, j: { left_shoulder: [x, 0.3, 0, vis], left_hip: [x + 0.5, 0.35, 0, vis], left_ankle: [x + 1, 0.4, 0, vis] } as never });

test('stick: first sight snaps, then moves smoothly toward the new place', () => {
  const s = createStick();
  assert.deepEqual(updateStick(s, frame(0, 0.5), 0).get('left_shoulder'), [0.5, 0.3]);
  const p = updateStick(s, frame(33, 0.6), 33).get('left_shoulder')!;
  assert.ok(Math.abs(p[0] - (0.5 + STICK_SMOOTHING * 0.1)) < 1e-9, `smoothed: ${p[0]}`);
});

test('stick: low-confidence joints are not drawn', () => {
  const s = createStick();
  assert.equal(updateStick(s, frame(0, 0.5, DRAW_MIN_VISIBILITY - 0.01), 0).size, 0);
});

test('stick: a joint unseen for a moment stays, then is forgotten (no frozen ghost limbs)', () => {
  const s = createStick();
  updateStick(s, frame(0, 0.5), 0);
  assert.equal(updateStick(s, null, STICK_FORGET_MS - 10).size, 3);
  assert.equal(updateStick(s, null, STICK_FORGET_MS + 10).size, 0);
});

test('stick: a big jump (someone else, re-detection) snaps instead of sliding', () => {
  const s = createStick();
  updateStick(s, frame(0, 0.2), 0);
  assert.deepEqual(updateStick(s, frame(33, 0.9), 33).get('left_shoulder'), [0.9, 0.3]);
});

test('avatar fit: the figure fills the panel inside the padding, centred; mirrored flips x', () => {
  const s = createStick();
  const pts = updateStick(s, frame(0, 0.5), 0);
  const f = fitProject(pts, 120, 120, false)!;
  const xs = [...pts.values()].map((p) => f.project(p[0], p[1])[0]);
  assert.ok(Math.min(...xs) >= 120 * 0.14 - 1e-6 && Math.max(...xs) <= 120 * 0.86 + 1e-6);
  const m = fitProject(pts, 120, 120, true)!;
  assert.ok(Math.abs(m.project(0.5, 0.3)[0] - (120 - f.project(0.5, 0.3)[0])) < 1e-9);
  assert.equal(fitProject(new Map(), 120, 120, false), null);
});

test('stick: a less sure joint is drawn fainter, and fades while unseen', () => {
  const s = createStick();
  updateStick(s, frame(0, 0.5, DRAW_FULL_VISIBILITY), 0);
  assert.equal(stickAlphas(s, 0).get('left_shoulder'), 1);
  const s2 = createStick();
  updateStick(s2, frame(0, 0.5, DRAW_MIN_VISIBILITY), 0);
  assert.equal(stickAlphas(s2, 0).get('left_shoulder'), DRAW_MIN_ALPHA);
  const later = stickAlphas(s, STICK_FORGET_MS / 2).get('left_shoulder')!;
  assert.ok(later < 1 && later > DRAW_MIN_ALPHA);
});
