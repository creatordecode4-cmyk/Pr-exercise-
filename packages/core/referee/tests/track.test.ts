// Unit tests for support/track.ts: visibility hysteresis + picture edge, body scale + identity glitch, drift, rest.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SUPPORT, type Frame, type Joint, type Landmark } from '../index.ts';
import { createBodyScale, createDrift, createRest, createVisFilter } from '../support/track.ts';

const C = SUPPORT.TRACK;
const fr = (t: number, j: Partial<Record<Joint, Landmark>>): Frame => ({ t, j });

test('vis filter: admits at VIS_ADMIT, keeps until below VIS_DROP (no flicker)', () => {
  const v = createVisFilter(9 / 16);
  const at = (vis: number, t: number) => v.push(fr(t, { nose: [0.3, 0.5, 0, vis] })).j.nose![3];
  assert.equal(at(0.55, 0), 0, 'below admit: not admitted');
  assert.ok(at(0.65, 33) >= C.VIS_ADMIT, 'admitted');
  assert.ok(at(0.45, 66) >= C.VIS_ADMIT, 'sags between drop and admit: kept');
  assert.equal(at(0.35, 99), 0, 'below drop: lost');
  assert.equal(at(0.55, 132), 0, 'must reach admit again');
});

test('vis filter: a point at or past the picture edge is extrapolated, never admitted', () => {
  const v = createVisFilter(9 / 16);
  const f = v.push(fr(0, {
    nose: [0.3, 0.005, 0, 0.99], // top edge
    left_wrist: [0.3, 1.2, 0, 0.99], // below the picture
    right_wrist: [9 / 16 - 0.001, 0.5, 0, 0.99], // right edge (aspect known)
    left_elbow: [0.3, 0.5, 0, 0.99],
  }));
  assert.equal(f.j.nose![3], 0);
  assert.equal(f.j.left_wrist![3], 0);
  assert.equal(f.j.right_wrist![3], 0);
  assert.ok(f.j.left_elbow![3] > 0);
  // Aspect unknown: the right edge is not checked.
  assert.ok(createVisFilter(null).push(fr(0, { right_wrist: [0.999, 0.5, 0, 0.99] })).j.right_wrist![3] > 0);
});

// A still body: shoulders 0.2 apart, torso 0.3 long, at offset (dx, dy), scaled by s.
const body = (t: number, dx = 0, dy = 0, s = 1): Frame => fr(t, {
  left_shoulder: [0.2 + dx, 0.3 + dy, 0, 0.9], right_shoulder: [0.2 + 0.2 * s + dx, 0.3 + dy, 0, 0.9],
  left_hip: [0.22 + dx, 0.3 + 0.3 * s + dy, 0, 0.9], right_hip: [0.18 + 0.2 * s + dx, 0.3 + 0.3 * s + dy, 0, 0.9],
  left_elbow: [0.15 + dx, 0.45 + dy, 0, 0.9], right_elbow: [0.25 + 0.2 * s + dx, 0.45 + dy, 0, 0.9],
});

test('body scale: L = running median of max(torso, shoulder width); in range', () => {
  const b = createBodyScale();
  let out = b.push(body(0));
  for (let i = 1; i < 10; i++) out = b.push(body(i * 33));
  assert.ok(Math.abs(out.L! - 0.3) < 0.01, `L ${out.L}`);
  assert.ok(out.scaleOk);
  assert.equal(out.glitch, null);
});

test('body scale: a one-frame jump is NOT a glitch; a body that stays moved or resized IS', () => {
  const b = createBodyScale();
  let t = 0;
  for (; t < 330; t += 33) b.push(body(t));
  assert.equal(b.push(body(t, 0.3, 0)).glitch, null, 'first frame of a jump: pending');
  t += 33;
  assert.equal(b.push(body(t)).glitch, null, 'back the next frame: a spike, ignored');
  t += 33;
  for (let k = 0; k < 5; k++, t += 33) b.push(body(t));
  b.push(body(t, 0.3, 0)); t += 33;
  assert.match(b.push(body(t, 0.3, 0)).glitch ?? '', /jumped/, 'still there: another body');
  // Scale: a body 60% bigger (someone nearer the phone).
  const s = createBodyScale();
  let u = 0;
  for (; u < 330; u += 33) s.push(body(u));
  s.push(body(u, 0, 0, 1.6)); u += 33;
  assert.match(s.push(body(u, 0, 0, 1.6)).glitch ?? '', /scale/);
});

test('drift: a still anchor ~0, a walker drifts several L; span grows with the window', () => {
  const d = createDrift(700);
  let x = 0;
  for (let t = 0; t <= 700; t += 33) x = d.push([0.3, 0.5], t, 0.3)!;
  assert.ok(x < 0.01);
  assert.ok(d.span(700) >= 660);
  const w = createDrift(700);
  for (let t = 0; t <= 700; t += 33) x = w.push([0.1 + t / 1000, 0.5], t, 0.3)!;
  assert.ok(x > C.ARM_DRIFT * 4, `walker drift ${x}`);
  assert.equal(w.push(null, 733, 0.3), null, 'lost: path cleared');
  assert.equal(w.span(733), 0);
});

test('rest: low percentile of slow samples; fast samples ignored; clamped', () => {
  const r = createRest();
  assert.equal(r.push(0.3, 0), 0, 'no samples yet: 0');
  let t = 0, v = 0;
  // Resting at 0.1 with fast reps up to 1.0 between rests.
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 20; i++, t += 33) v = r.push(0.1, t);
    for (let i = 1; i <= 10; i++, t += 33) v = r.push(0.1 + 0.09 * i, t);
    for (let i = 9; i >= 0; i--, t += 33) v = r.push(0.1 + 0.09 * i, t);
  }
  assert.ok(Math.abs(v - 0.1) < 0.02, `rest ${v}`);
  const hi = createRest();
  for (let i = 0; i < 40; i++) v = hi.push(2, i * 33);
  assert.equal(v, C.REST_HI, 'clamped to REST_HI');
});
