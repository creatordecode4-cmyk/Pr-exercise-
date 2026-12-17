// Lunges with the phone close and low (support/torso-drop.ts). SYNTHETIC stick bodies only (tests/lunge-close.ts):
// they show the rules work as meant, not that real phones behave like this. All thresholds are untested starting values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Frame, PoseView } from '../types.ts';
import { poseView } from '../geometry.ts';
import { bodyPitch, chooseLungeCounter, countingFilter, createTorsoDropCounter, LUNGE_TYPE_UNVERIFIED, viewFromWidth } from '../support/torso-drop.ts';
import { CASES, CLOSE_CAMS, score } from './lunge-close.ts';
import { lungeSet } from './lunge-cam.ts';

const why = (d: readonly { at_ms: number; kind: string; reason: string | null; excursion?: number | null }[]) =>
  d.map((x) => `${x.at_ms}ms ${x.kind}: ${x.reason} (${x.excursion})`).join('\n');

for (const c of CASES) {
  test(`close lunges: ${c.name} -> ${c.expect}`, () => {
    const s = score(c);
    assert.equal(s.missed, 0, `missed\n${why(s.decisions)}`);
    assert.equal(s.phantom, 0, `phantom\n${why(s.decisions)}`);
    assert.equal(s.double, 0, `double\n${why(s.decisions)}`);
  });
}

test('close lunges: the feet counter is kept when the feet are seen (far phone), torso counter when they are not', () => {
  assert.equal(score(CASES.find((c) => c.name.startsWith('low 1.5'))!).mode, 'feet');
  assert.equal(score(CASES.find((c) => c.name.startsWith('low 1.3 m, feet out'))!).mode, 'torso');
});

test('close lunges: knees out of view = counted with the "lunge type not checked" note', () => {
  const s = score(CASES.find((c) => c.name.startsWith('low 1.3 m, knees masked'))!);
  assert.ok(s.reps.every((r) => r.reason === LUNGE_TYPE_UNVERIFIED), why(s.decisions));
});

test('counting filter: a repeated or older timestamp never moves it (no divide by zero); a gap resets it', () => {
  const f = countingFilter(1, 0.4, 300);
  f.push(0, 0);
  const a = f.push(1, 33);
  assert.equal(f.push(5, 33), a, 'same timestamp: ignored');
  assert.equal(f.push(5, 20), a, 'older timestamp: ignored');
  assert.ok(Number.isFinite(f.push(1, 66)));
  assert.equal(f.push(3, 1000), 3, 'after a gap > 300 ms it starts from the new value');
});

test('view from shoulder width per torso length: front >= 0.6, oblique 0.3-0.6, side < 0.3', () => {
  assert.equal(viewFromWidth(0.8), 'front');
  assert.equal(viewFromWidth(0.45), 'oblique');
  assert.equal(viewFromWidth(0.1), 'side');
  assert.equal(viewFromWidth(null), null);
});

test('camera pitch from a standing torso in 3D: a phone low and tilted up reads about its real tilt', () => {
  // low13: 0.5 m high, aimed at 0.9 m, 1.3 m away -> about 17 degrees up.
  const fr = lungeSet({ kind: 'reverse', reps: 1 }, { cam: CLOSE_CAMS.low13, seed: 2, worldJitter: 0 });
  const p = bodyPitch(poseView(fr[5]));
  // The synthetic torso leans 2.3 degrees forward (shoulders 2 cm ahead of the hips), so about 14.8 is right.
  assert.ok(p !== null && Math.abs(p - (17.1 - 2.3)) < 1.5, `pitch ${p}`);
  const level = lungeSet({ kind: 'reverse', reps: 1 }, { cam: { pos: [0, 0.9, 3], at: [0, 0.9, 0], vfov: 69, aspect: 9 / 16 }, seed: 2, worldJitter: 0 });
  assert.ok(Math.abs(bodyPitch(poseView(level[5]))! + 2.3) < 1.5);
});

test('lunge chooser: rep numbers continue across the switch and only one counter counts', () => {
  let n = 0;
  const fake = { count: 0, decisions: [], phase: 'up', push: () => (n++ === 3 ? { rep_no: ++fake.count, valid: true, reason: null, form_score: 1, angles: {} } : null), reset() {} };
  const torso = createTorsoDropCounter({ MIN_REP_MS: 800, TOO_FAST: 'fast' }, (f: Frame): PoseView => poseView(f));
  const c = chooseLungeCounter(fake as unknown as Parameters<typeof chooseLungeCounter>[0], torso);
  const fr = lungeSet({ kind: 'reverse', reps: 3 }, { cam: CLOSE_CAMS.low13, seed: 2 });
  const evs = fr.map((f) => c.push(f)).filter(Boolean);
  assert.equal(c.mode, 'torso');
  assert.equal(evs[0]!.rep_no, 1, 'the feet counter\'s rep before the switch');
  assert.deepEqual(evs.map((e) => e!.rep_no), evs.map((_, i) => i + 1), 'numbered 1, 2, 3... with no gap or repeat');
  assert.equal(c.count, evs.length);
  assert.ok('phase' in c && 'armed' in c, 'the session asks "phase" in counter');
});

