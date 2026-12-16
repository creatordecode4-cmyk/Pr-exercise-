import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStick, DRAW_FULL_VISIBILITY, DRAW_MIN_ALPHA, DRAW_MIN_VISIBILITY, fitProject, STICK_BODY_JUMP, STICK_FORGET_MS, STICK_SMOOTHING, stickAlphas, updateStick } from './stick.ts';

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

test('stick: shoulders lost = the whole figure holds still, then disappears (no loose limbs moving on their own)', () => {
  const s = createStick();
  updateStick(s, frame(0, 0.5), 0);
  // Next frame only the hip and ankle are seen, far away: nothing moves.
  const legsOnly = { t: 33, j: { left_hip: [1.2, 0.6, 0, 0.9], left_ankle: [1.3, 0.9, 0, 0.9] } as never };
  const held = updateStick(s, legsOnly, 33);
  assert.deepEqual(held.get('left_hip'), [1, 0.35]);
  assert.deepEqual(held.get('left_shoulder'), [0.5, 0.3]);
  assert.equal(updateStick(s, legsOnly, STICK_FORGET_MS + 10).size, 0);
});

test('stick: the whole body moving at once (walking past the phone) snaps every joint together', () => {
  const s = createStick();
  updateStick(s, frame(0, 0.5), 0);
  // Every joint moved 0.15 (over STICK_BODY_JUMP, under the single-joint snap of 0.25).
  assert.ok(0.15 > STICK_BODY_JUMP);
  const pts = updateStick(s, frame(33, 0.65), 33);
  assert.deepEqual(pts.get('left_shoulder'), [0.65, 0.3]);
  assert.deepEqual(pts.get('left_ankle'), [1.65, 0.4]);
});
