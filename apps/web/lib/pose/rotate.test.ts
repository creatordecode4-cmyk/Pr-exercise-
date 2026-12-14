import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRotationChooser, keyScore, looksHorizontal, rotatedSize, rotatePoint, unrotate, unrotateWorld, type Mark, type Rot } from './rotate.ts';

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
const m = (x: number, y: number, z = 0, visibility = 0.9): Mark => ({ x, y, z, visibility });

/** Turns an original pixel the way the canvas does (translate + rotate), then normalises to the turned picture. */
function canvasTurn(X: number, Y: number, W: number, H: number, rot: Rot): [number, number] {
  if (rot === 0) return [X / W, Y / H];
  // Clockwise: translate(H, 0) then rotate(+90°): (X, Y) -> (H - Y, X); turned picture is H wide, W tall.
  if (rot === 90) return [(H - Y) / H, X / W];
  // Anticlockwise: translate(0, W) then rotate(-90°): (X, Y) -> (Y, W - X).
  return [Y / H, (W - X) / W];
}

test('rotate: turned picture size swaps width and height', () => {
  assert.deepEqual(rotatedSize(1280, 720, 0), [1280, 720]);
  assert.deepEqual(rotatedSize(1280, 720, 90), [720, 1280]);
  assert.deepEqual(rotatedSize(1280, 720, -90), [720, 1280]);
});

test('rotate: a point found in the turned picture maps back to the same original pixel (both turns)', () => {
  const W = 1280, H = 720, aspect = W / H;
  for (const rot of [90, -90] as const) {
    for (const [X, Y] of [[0, 0], [1280, 0], [0, 720], [300, 500], [1000, 100]]) {
      const [u, v] = canvasTurn(X, Y, W, H, rot);
      const back = unrotate(m(u, v), rot, aspect);
      near(back.x, X / W); near(back.y, Y / H);
    }
  }
});

test('rotate: unrotate undoes rotatePoint, keeps visibility, rescales z', () => {
  const aspect = 16 / 9;
  for (const rot of [0, 90, -90] as const) {
    const p = m(0.2, 0.7, -0.3, 0.42);
    const q = unrotate(rotatePoint(p, rot, aspect), rot, aspect);
    near(q.x, p.x); near(q.y, p.y); near(q.z, p.z); assert.equal(q.visibility, 0.42);
  }
  near(unrotate(m(0.5, 0.5, 0.9), 90, 16 / 9).z, 0.9 * 9 / 16);
});

test('rotate: a lying body in the turned picture is horizontal again in the original', () => {
  // Upright in the clockwise-turned picture: shoulders at the top, hips below.
  const pose = Array.from({ length: 33 }, () => m(0.5, 0.5));
  pose[11] = m(0.5, 0.2); pose[12] = m(0.5, 0.2); pose[23] = m(0.5, 0.6); pose[24] = m(0.5, 0.6);
  assert.equal(looksHorizontal(pose, 9 / 16), false);
  const back = pose.map((p) => unrotate(p, 90, 16 / 9));
  assert.equal(looksHorizontal(back, 16 / 9), true);
});

test('rotate: key score takes the better side of each pair', () => {
  const pose = Array.from({ length: 33 }, () => m(0.5, 0.5, 0, 0.1));
  for (const i of [11, 13, 15, 23, 25, 27]) pose[i] = m(0.5, 0.5, 0, 0.9); // left side only
  near(keyScore(pose), 0.9);
  assert.equal(keyScore(null), 0);
});

test('rotation chooser: does not check an upright, clearly seen body', () => {
  const c = createRotationChooser({ EVERY: 5 });
  for (let i = 0; i < 50; i++) assert.equal(c.tick(0.9, false), false);
});

test('rotation chooser: a lying body is re-checked every N frames', () => {
  const c = createRotationChooser({ EVERY: 5 });
  const hits = Array.from({ length: 20 }, () => c.tick(0.9, true)).filter(Boolean).length;
  assert.equal(hits, 4);
});

test('rotation chooser: switches only after the better turn wins twice by the margin, then stays (no flicker)', () => {
  const c = createRotationChooser();
  assert.equal(c.decide({ 0: 0.5, 90: 0.8, [-90]: 0.3 }), 0); // one win: not yet
  assert.equal(c.decide({ 0: 0.5, 90: 0.8, [-90]: 0.3 }), 90); // second win in a row: switch
  assert.equal(c.decide({ 0: 0.65, 90: 0.6, [-90]: 0.3 }), 90); // within the margin: stays
  assert.equal(c.decide({ 0: 0.65, 90: 0.6, [-90]: 0.3 }), 90);
  assert.equal(c.decide({ 0: 0.75, 90: 0.6, [-90]: 0.3 }), 90); // one win
  assert.equal(c.decide({ 0: 0.6, 90: 0.6, [-90]: 0.3 }), 90); // the streak is broken
  assert.equal(c.decide({ 0: 0.75, 90: 0.6, [-90]: 0.3 }), 90);
  assert.equal(c.decide({ 0: 0.75, 90: 0.6, [-90]: 0.3 }), 0);
});

test('rotation chooser: a confident pose is kept unless another turn is far better', () => {
  const c = createRotationChooser();
  // Seen on a real photo: upright 0.75, turned 0.77 with joints misplaced. Must not switch.
  for (let i = 0; i < 5; i++) assert.equal(c.decide({ 0: 0.75, 90: 0.77, [-90]: 0.6 }), 0);
  for (let i = 0; i < 5; i++) assert.equal(c.decide({ 0: 0.72, 90: 0.85, [-90]: 0.6 }), 0);
  c.decide({ 0: 0.72, 90: 0.95, [-90]: 0.6 });
  assert.equal(c.decide({ 0: 0.72, 90: 0.95, [-90]: 0.6 }), 90);
});

test('rotation chooser: wins must be by the same turn', () => {
  const c = createRotationChooser();
  c.decide({ 0: 0.4, 90: 0.8, [-90]: 0.3 });
  assert.equal(c.decide({ 0: 0.4, 90: 0.3, [-90]: 0.8 }), 0);
  assert.equal(c.decide({ 0: 0.4, 90: 0.3, [-90]: 0.8 }), -90);
});

test('rotate: world landmarks turn back the same way as picture points (directions match)', () => {
  const a: Mark = { x: 0.3, y: 0.2, z: 0, visibility: 1 }, b: Mark = { x: 0.7, y: 0.6, z: 0, visibility: 1 };
  for (const rot of [90, -90] as const) {
    const ta = rotatePoint(a, rot, 1), tb = rotatePoint(b, rot, 1);
    const back = unrotateWorld({ x: tb.x - ta.x, y: tb.y - ta.y, z: 0.5 }, rot);
    assert.ok(Math.abs(back.x - (b.x - a.x)) < 1e-9 && Math.abs(back.y - (b.y - a.y)) < 1e-9, `rot ${rot}`);
    assert.equal(back.z, 0.5);
  }
  assert.deepEqual(unrotateWorld({ x: 1, y: 2, z: 3 }, 0), { x: 1, y: 2, z: 3 });
});
