import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mark } from './rotate.ts';
import { createLandmarkFilter, fillHiddenSide, TRACK } from './track.ts';

const ASPECT = 16 / 9;
const vis = (v: number) => () => v;

/** A side-on push-up body (left side to the camera), centred at (cx, cy) in picture units, elbow angle in degrees. */
function body(cx = 0.5, cy = 0.6, elbow = 170, near: (i: number) => number = vis(0.95), far: (i: number) => number = vis(0.2)): Mark[] {
  const p: Mark[] = Array.from({ length: 33 }, () => ({ x: cx, y: cy, z: 0, visibility: 0.1 }));
  const s = [cx - 0.15, cy - 0.05]; // shoulder (x is picture-width units: divide lengths by the aspect)
  const upper = 0.14, fore = 0.14;
  const a = (elbow * Math.PI) / 180;
  const e = [s[0], s[1] + upper]; // upper arm straight down
  const w = [e[0] + (Math.sin(Math.PI - a) * fore) / ASPECT, e[1] + Math.cos(Math.PI - a) * fore];
  const set = (i: number, x: number, y: number) => { p[i] = { x, y, z: 0, visibility: (i % 2 ? near : far)(i) }; };
  const pts: [number, number][] = [s as [number, number], e as [number, number], w as [number, number],
    [cx + 0.05, cy - 0.04], [cx + 0.15, cy - 0.03], [cx + 0.25, cy - 0.02]];
  [[11, 12], [13, 14], [15, 16], [23, 24], [25, 26], [27, 28]].forEach(([l, r], k) => {
    set(l, pts[k][0], pts[k][1]);
    set(r, pts[k][0] + 0.005, pts[k][1]); // far side: right behind the near side
  });
  return p;
}
const angle = (m: Mark[]) => {
  const [s, e, w] = [m[11], m[13], m[15]];
  const u = [(s.x - e.x) * ASPECT, s.y - e.y], v = [(w.x - e.x) * ASPECT, w.y - e.y];
  return (Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI;
};

test('track: a steady body passes through unchanged (within smoothing)', () => {
  const f = createLandmarkFilter(() => ASPECT);
  let out = null;
  for (let t = 0; t < 1000; t += 33) out = f.push(body(), t);
  assert.ok(out!.marks);
  assert.ok(Math.abs(out!.marks![11].x - body()[11].x) < 1e-3);
});

test('track: smoothing keeps the depth of a real rep (bottom within 5°)', () => {
  const f = createLandmarkFilter(() => ASPECT);
  let lowest = 180;
  for (let t = 0; t <= 1600; t += 50) { // 1.6 s rep at 20 fps: 170° -> 80° -> 170°
    const e = 125 - 45 * Math.cos((2 * Math.PI * t) / 1600);
    const out = f.push(body(0.5, 0.6, e), t);
    lowest = Math.min(lowest, angle(out.marks!));
  }
  assert.ok(lowest < 85, `bottom seen as ${lowest.toFixed(1)}°`);
});

test('track: a short dropout keeps the last place with fading confidence, a long one lets go', () => {
  const f = createLandmarkFilter(() => ASPECT);
  for (let t = 0; t < 500; t += 33) f.push(body(), t);
  const lost = body(); lost[13] = { ...lost[13], visibility: 0.05 };
  const short = f.push(lost, 600).marks!;
  assert.ok(short[13].visibility >= TRACK.SEEN, 'elbow still trusted right after it is lost');
  assert.ok(Math.abs(short[13].y - body()[13].y) < 1e-3);
  const long = f.push(lost, 600 + TRACK.HOLD_MS + 50).marks!;
  assert.ok(long[13].visibility < TRACK.SEEN, 'elbow let go after HOLD_MS');
});

test('track: nobody found holds the body briefly, then reports nobody', () => {
  const f = createLandmarkFilter(() => ASPECT);
  for (let t = 0; t < 500; t += 33) f.push(body(), t);
  assert.ok(f.push(null, 550).marks);
  assert.equal(f.push(null, 550 + TRACK.HOLD_MS + 50).marks, null);
});

test('track: a jump to another body is held back, and accepted if it stays', () => {
  const f = createLandmarkFilter(() => ASPECT);
  for (let t = 0; t < 500; t += 33) f.push(body(0.5), t);
  const other = body(0.9, 0.3); // different place
  const first = f.push(other, 533);
  assert.equal(first.holdingJump, true);
  assert.ok(Math.abs(first.marks![11].x - body(0.5)[11].x) < 0.01, 'still shows the body we were following');
  let out = first;
  for (let t = 566; t < 533 + TRACK.JUMP_HOLD_MS + 100; t += 33) out = f.push(other, t);
  assert.equal(out.holdingJump, false);
  assert.ok(Math.abs(out.marks![11].x - other[11].x) < 0.01, 'the new body is followed once it stays');
});

test('track: one joint teleporting for a frame is ignored', () => {
  const f = createLandmarkFilter(() => ASPECT);
  for (let t = 0; t < 500; t += 33) f.push(body(), t);
  const glitch = body(); glitch[15] = { ...glitch[15], x: 0.95, y: 0.05 };
  const out = f.push(glitch, 533).marks!;
  assert.ok(Math.abs(out[15].x - body()[15].x) < 0.01);
});

test('track: side-on, the hidden far side is filled from the near side (below the drawing threshold)', () => {
  const marks = body();
  const filled = fillHiddenSide(marks, ASPECT);
  assert.ok(filled.has(14) && filled.has(16) && filled.has(28), 'far elbow, wrist, ankle filled');
  assert.equal(marks[14].x, marks[13].x);
  assert.equal(marks[14].visibility, TRACK.INFERRED_VIS);
  assert.ok(TRACK.INFERRED_VIS >= 0.5 && TRACK.INFERRED_VIS < 0.65);
});

test('track: facing the camera, nothing is copied across', () => {
  const marks = body();
  marks[12] = { ...marks[12], x: marks[11].x + 0.15 }; // shoulders far apart: front view
  assert.equal(fillHiddenSide(marks, ASPECT).size, 0);
});

test('low light: a silhouette (every joint at confidence 0.35) is still a body, not "nobody"', () => {
  const dim = body().map((m) => ({ ...m, visibility: 0.35 }));
  const normal = createLandmarkFilter(() => ASPECT);
  assert.equal(normal.push(dim, 0).marks, null, 'normal mode: nobody');
  const lit = createLandmarkFilter(() => ASPECT, { light: () => true });
  assert.ok(lit.push(dim, 0).marks, 'lighting says backlit: a body');
  // By itself: the key joints' confidence stays low for a while.
  const auto = createLandmarkFilter(() => ASPECT);
  let out = null;
  for (let t = 0; t < 2000; t += 33) out = auto.push(dim, t).marks;
  assert.ok(out && auto.low, 'auto low mode after a moment');
  // Nobody really there (confidence ~0.1): still nobody.
  const none = createLandmarkFilter(() => ASPECT, { light: () => true });
  assert.equal(none.push(body().map((m) => ({ ...m, visibility: 0.1 })), 0).marks, null);
});

test('track: smooth false passes each joint through as the model gave it (core smooths once), holds still work', () => {
  const f = createLandmarkFilter(() => ASPECT, { smooth: false });
  for (let t = 0; t < 500; t += 33) f.push(body(), t);
  const moved = body(0.5, 0.6, 120);
  const out = f.push(moved, 533).marks!;
  assert.ok(Math.abs(out[15].x - moved[15].x) < 1e-9 && Math.abs(out[15].y - moved[15].y) < 1e-9, 'wrist not smoothed');
  const lost = body(); lost[13] = { ...lost[13], visibility: 0.05 };
  assert.ok(f.push(lost, 566).marks![13].visibility >= TRACK.SEEN, 'short dropout still held');
});
