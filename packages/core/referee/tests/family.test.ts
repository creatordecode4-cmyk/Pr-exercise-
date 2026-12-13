// Push-up variants and the live form light, on SYNTHETIC landmark sets (fixtures/generate.ts), not real recordings.
// Incline, decline and wall push-ups are the push-up set rotated in the image (elbow angles don't change with tilt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSession, declinePushup, dip, inclinePushup, judgeSet, pikePushup, pushup, wallPushup, widePushup,
  type Frame, type Landmark,
} from '../index.ts';
import { pushupSet } from './fixtures/generate.ts';
import { ASPECT, place } from './place.ts';

/** Rotates every landmark around the wrist area. Positive = clockwise on screen (y is down). */
function tilt(frames: Frame[], deg: number): Frame[] {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const [ox, oy] = [1.4, 0];
  return frames.map((f) => ({
    t: f.t,
    j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => {
      const [x, y, z, v] = l as Landmark;
      const dx = x - ox, dy = y - oy;
      return [k, [ox + dx * c - dy * s, oy + dx * s + dy * c, z, v]];
    })),
  }));
}

const clean = (n: number) => pushupSet(Array.from({ length: n }, () => ({ bottom: 80 })), 3);
const sagging = (n: number) => pushupSet(Array.from({ length: n }, () => ({ bottom: 80, sag: 0.16 })), 4);
const valid = (reps: { valid: boolean }[]) => reps.filter((r) => r.valid).length;

test('wide push-up uses push-up rules: clean set counts, half reps do not', () => {
  assert.equal(valid(judgeSet(widePushup, clean(6))), 6);
  const half = judgeSet(widePushup, pushupSet([{ bottom: 80 }, { bottom: 125 }, { bottom: 80 }], 5));
  assert.equal(half.length, 3);
  assert.equal(valid(half), 2);
  assert.match(half[1].reason!, /Not deep enough/);
});

test('incline and decline (body tilted ~25°): clean reps count, sagging hips are still caught', () => {
  for (const [ex, deg] of [[inclinePushup, -25], [declinePushup, 20]] as const) {
    assert.equal(valid(judgeSet(ex, tilt(clean(5), deg))), 5, `${ex.id} clean`);
    const bad = judgeSet(ex, tilt(sagging(5), deg));
    assert.equal(bad.length, 5, `${ex.id} still counts attempts`);
    assert.ok(bad.every((r) => !r.valid && /Hips sagging/.test(r.reason!)), `${ex.id} sag flagged`);
  }
});

test('wall push-up (body almost upright): counts reps and flags a bent body with the tilt-proof check', () => {
  assert.equal(valid(judgeSet(wallPushup, tilt(clean(5), -70))), 5);
  // a clearly bent body (hips well out of line)
  const bent = pushupSet(Array.from({ length: 5 }, () => ({ bottom: 80, sag: 0.25 })), 4);
  const bad = judgeSet(wallPushup, tilt(bent, -70));
  assert.ok(bad.length === 5 && bad.every((r) => !r.valid && /Back not straight/.test(r.reason!)));
});

test('pike push-up: a piked set counts; dropping into a flat push-up is flagged', () => {
  // sag < 0 lifts the hips: -0.45 gives a shoulder-hip-ankle angle of roughly 110°
  const piked = pushupSet(Array.from({ length: 4 }, () => ({ bottom: 80, sag: -0.45 })), 6);
  const flat = clean(4);
  assert.equal(valid(judgeSet(pikePushup, piked)), 4);
  const dropped = judgeSet(pikePushup, flat);
  assert.ok(dropped.length === 4 && dropped.every((r) => !r.valid && /Hips dropping/.test(r.reason!)));
});

test('dip: elbow-angle counter counts full reps; a very deep rep is flagged for the shoulders', () => {
  // Same elbow motion as a push-up (the dip referee reads the elbow only).
  assert.equal(valid(judgeSet(dip, clean(4))), 4);
  const deep = judgeSet(dip, pushupSet([{ bottom: 80 }, { bottom: 50 }], 8));
  assert.equal(deep[0].valid, true);
  assert.equal(deep[1].valid, false);
  assert.match(deep[1].reason!, /Too deep/);
});

test('live form light: green on a clean set, red while hips sag, amber in the warning zone', () => {
  const levels = (frames: Frame[]) => {
    const s = createSession(pushup, ASPECT);
    const seen = new Set<string>();
    for (const f of place(frames)) seen.add(s.push(f).level);
    return seen;
  };
  const ok = levels(clean(3));
  assert.ok(ok.has('good') && !ok.has('bad'), `clean: ${[...ok]}`);
  const red = levels(sagging(3));
  assert.ok(red.has('bad'), `sagging: ${[...red]}`);
  const amber = levels(pushupSet(Array.from({ length: 3 }, () => ({ bottom: 80, sag: 0.075 })), 9));
  assert.ok(amber.has('warn') && !amber.has('bad'), `slight sag: ${[...amber]}`);
});
