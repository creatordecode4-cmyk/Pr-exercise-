// The drawn skeleton (support/overlay.ts), the one video-to-screen transform (frame.ts) and the lock layer against a
// static object. Synthetic frames only; thresholds are untested starting values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Frame, Joint } from '../types.ts';
import { SUPPORT } from '../support/config.ts';
import { createOverlay } from '../support/overlay.ts';
import { countPeople, createBodyTracker } from '../support/person.ts';
import { videoToDisplay } from '../frame.ts';

const O = SUPPORT.OVERLAY;
const pose = (t: number, x = 0.3, vis = 0.9): Frame => ({
  t, j: { left_shoulder: [x, 0.3, 0, vis], right_shoulder: [x + 0.1, 0.3, 0, vis], left_hip: [x, 0.6, 0, vis], right_hip: [x + 0.1, 0.6, 0, 0.3] },
});

test('overlay: never cleared at once: held HOLD_MS, faded over FADE_MS, then gone', () => {
  const o = createOverlay();
  for (let t = 0; t <= 1000; t += 33) o.push(pose(t), t);
  const at = (dt: number) => o.push(null, 1000 + dt);
  const h = at(200);
  assert.equal(h.state, 'held'); assert.equal(h.alpha, 1); assert.ok(h.frame);
  const f = at(O.HOLD_MS + O.FADE_MS / 2);
  assert.equal(f.state, 'fading'); assert.ok(f.alpha > 0.3 && f.alpha < 0.7, `alpha ${f.alpha}`);
  assert.equal(at(O.HOLD_MS + O.FADE_MS + 50).state, 'gone');
});

test('overlay: empty scene -> no solid skeleton after ~1 s', () => {
  const o = createOverlay();
  let last = o.push(null, 0);
  for (let t = 0; t <= 1200; t += 33) last = o.push({ t, j: {} }, t);
  assert.equal(last.frame, null); assert.equal(last.alpha, 0);
});

test('overlay: while held it moves on at the last speed for at most EXTRAP_MS (damped), never further', () => {
  const o = createOverlay();
  for (let t = 0; t <= 1000; t += 33) o.push(pose(t, 0.1 + 0.0003 * t), t); // 0.3 units per second
  const lastX = o.push(null, 1000).frame!.j.left_shoulder![0];
  const far = o.push(null, 1000 + 350).frame!.j.left_shoulder![0];
  const maxAhead = 0.3 * (O.EXTRAP_MS / 1000) * O.EXTRAP_DAMP + 0.002;
  assert.ok(far - lastX <= maxAhead && far >= lastX - 0.002, `moved ${far - lastX}`);
});

test('overlay: lost then found elsewhere after a gap > RESET_GAP_MS -> drawn at the new place at once (no slide)', () => {
  const o = createOverlay();
  for (let t = 0; t <= 1000; t += 33) o.push(pose(t, 0.1), t);
  const back = o.push(pose(1000 + O.RESET_GAP_MS + 100, 0.4), 1000 + O.RESET_GAP_MS + 100);
  assert.equal(back.state, 'live');
  assert.ok(Math.abs(back.frame!.j.left_shoulder![0] - 0.4) < 1e-9);
});

test('overlay: a repeated or older timestamp is ignored; low-visibility joints are ghosts', () => {
  const o = createOverlay();
  o.push(pose(0), 0);
  const a = o.push(pose(33, 0.32), 33);
  const b = o.push(pose(33, 0.9), 33);
  assert.deepEqual(b.frame!.j.left_shoulder, a.frame!.j.left_shoulder);
  assert.ok(o.push(pose(20, 0.9), 20).frame!.j.left_shoulder![0] < 0.5);
  assert.ok(a.ghost.has('right_hip' as Joint) && !a.ghost.has('left_hip' as Joint));
});

test('one video-to-screen transform: markers at the 4 image corners land right (portrait, landscape, mirrored, not)', () => {
  // Expected positions worked out by hand for a 3:4 portrait image and a 16:9 landscape image.
  const cases: { name: string; aspect: number; w: number; h: number; mirror: boolean; fit: 'cover' | 'contain'; tl: [number, number]; br: [number, number] }[] = [
    // Portrait 3:4 image in a 390x844 view, cover: height leads? 0.75 > 0.462 -> yes: w = 844*0.75 = 633, left = -121.5.
    { name: 'portrait cover', aspect: 0.75, w: 390, h: 844, mirror: false, fit: 'cover', tl: [-121.5, 0], br: [511.5, 844] },
    { name: 'portrait cover mirrored', aspect: 0.75, w: 390, h: 844, mirror: true, fit: 'cover', tl: [511.5, 0], br: [-121.5, 844] },
    // Landscape 16:9 image in an 844x390 view, cover: 1.778 < 2.164 -> width leads: h = 844/1.778 = 474.75, top = -42.375.
    { name: 'landscape cover', aspect: 16 / 9, w: 844, h: 390, mirror: false, fit: 'cover', tl: [0, -42.375], br: [844, 432.375] },
    { name: 'landscape cover mirrored', aspect: 16 / 9, w: 844, h: 390, mirror: true, fit: 'cover', tl: [844, -42.375], br: [0, 432.375] },
    // Contain: the whole picture with bars. Portrait 3:4 in 390x844: w = 390, h = 520, top = 162.
    { name: 'portrait contain', aspect: 0.75, w: 390, h: 844, mirror: false, fit: 'contain', tl: [0, 162], br: [390, 682] },
    { name: 'landscape contain mirrored', aspect: 16 / 9, w: 844, h: 390, mirror: true, fit: 'contain', tl: [768.667, 0], br: [75.333, 390] },
  ];
  for (const c of cases) {
    const at = videoToDisplay(c.aspect, c.w, c.h, c.mirror, c.fit);
    const near = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.002 * Math.max(c.w, c.h);
    assert.ok(near(at(0, 0), c.tl), `${c.name} top-left ${at(0, 0)}`);
    assert.ok(near(at(c.aspect, 1), c.br), `${c.name} bottom-right ${at(c.aspect, 1)}`);
    // The other two corners follow from the first two (a rectangle, no shear): mirror applied exactly once.
    assert.ok(near(at(c.aspect, 0), [c.br[0], c.tl[1]]) && near(at(0, 1), [c.tl[0], c.br[1]]), `${c.name} other corners`);
    // The centre of the picture is the centre of the view.
    assert.ok(near(at(c.aspect / 2, 0.5), [c.w / 2, c.h / 2]), `${c.name} centre`);
  }
});

test('lock layer: a static fridge-like box never locks, even when counting asks to lock', () => {
  // A pose the model hangs on a fridge or a cupboard: corners as shoulders and hips, a box much wider than a torso is
  // long. (A pose with a person's proportions on a still object is NOT caught by shape alone: see the README.)
  const tr = createBodyTracker();
  const box = (t: number): Frame => {
    const j: Frame['j'] = {};
    const pts: [Joint, number, number][] = [['left_shoulder', 0.1, 0.3], ['right_shoulder', 0.9, 0.3], ['left_hip', 0.1, 0.62], ['right_hip', 0.9, 0.62],
      ['left_knee', 0.1, 0.8], ['right_knee', 0.9, 0.8], ['left_elbow', 0.1, 0.45], ['right_elbow', 0.9, 0.45], ['left_wrist', 0.1, 0.6], ['right_wrist', 0.9, 0.6],
      ['left_ankle', 0.1, 0.97], ['right_ankle', 0.9, 0.97], ['nose', 0.5, 0.15]];
    for (const [k, x, y] of pts) j[k] = [x, y, 0, 0.8];
    return { t, j };
  };
  let locked = false;
  for (let t = 0; t < 5000; t += 33) { const o = tr.push([box(t)], t); tr.arm(); locked ||= o.state === 'locked'; }
  assert.equal(locked, false);
});

test('people count (camera coach): the same body twice is one person; two bodies apart are two; a box is none', () => {
  const body = (dx: number, w = 0.2): Frame => {
    const j: Frame['j'] = {};
    const pts: [Joint, number, number][] = [['left_shoulder', 0.3, 0.3], ['right_shoulder', 0.3 + w, 0.3], ['left_hip', 0.32, 0.6], ['right_hip', 0.28 + w, 0.6],
      ['left_elbow', 0.28, 0.45], ['right_elbow', 0.32 + w, 0.45], ['left_wrist', 0.28, 0.58], ['right_wrist', 0.32 + w, 0.58],
      ['left_knee', 0.32, 0.78], ['right_knee', 0.28 + w, 0.78], ['left_ankle', 0.32, 0.95], ['right_ankle', 0.28 + w, 0.95], ['nose', 0.3 + w / 2, 0.2]];
    for (const [k, x, y] of pts) j[k] = [x + dx, y, 0, 0.9];
    return { t: 0, j };
  };
  assert.equal(countPeople([]), 0);
  assert.equal(countPeople([body(0)]), 1);
  assert.equal(countPeople([body(0), body(0.03)]), 1, 'a near-duplicate pose');
  assert.equal(countPeople([body(0), body(0.6)]), 2, 'a second person a body-width away');
  assert.equal(countPeople([body(0), body(0.6, 1.2)]), 1, 'a box-shaped second pose is not a person');
});
