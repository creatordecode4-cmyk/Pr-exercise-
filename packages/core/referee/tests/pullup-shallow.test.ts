// Shallow and back-to-back pull-up / dip reps, walk-ins and tracking drop-outs (support/cycle.ts session + range rule).
// SYNTHETIC: a 3D stick body through a pinhole phone camera (tests/cycle-cam.ts), not recordings of people.
//
// The real report (Dec 2026): phone on the floor ~1 m away looking up. 2–3 moderate reps were counted as 1, and a
// person walking past at the start made a "not counted" attempt. Counts and phantoms are checked as SEPARATE numbers:
// `counted` = valid reps, `phantoms` = attempts (counted or not) that no rep caused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RANGE_LABEL, SUPPORT } from '../index.ts';
import { CAMS, PULL_TOP, cameraSet, runCam, showReps, type Plan, type Rep } from './cycle-cam.ts';

type Kind = 'pullup' | 'dip';
const aspectOf = (cam: string, kind: Kind) => CAMS[cam][kind].aspect ?? 9 / 16;
const go = (kind: Kind, cam: string, reps: Rep[], seed = 1, plan: Plan = {}) =>
  runCam(kind, cameraSet(kind, reps, { cam: CAMS[cam][kind], seed }, plan), aspectOf(cam, kind));
const counted = (r: { reps: { valid: boolean }[] }) => r.reps.filter((x) => x.valid).length;

// Back-to-back: hardly any pause between reps.
const quick = (r: Rep = {}): Rep => ({ rest: 0.15, hold: 0.1, up: 0.8, down: 0.9, ...r });

test('config: generous return is the default, MIN_REP_MS unchanged', () => {
  assert.equal(SUPPORT.TRACK.RETURN_STRICT, false);
  assert.ok(SUPPORT.TRACK.RETURN_FRAC >= 0.3 && SUPPORT.TRACK.RETURN_FRAC <= 0.5);
  assert.ok(SUPPORT.TRACK.COUNT_FRAC === 0.4 && SUPPORT.TRACK.COUNT_MIN === 0.15);
});

// ---------- (a) back-to-back shallow reps are NOT merged ----------

test('(a) floor camera: 3 back-to-back moderate pull-ups (elbow ~80° at the top) = 3 counted, 0 merged', () => {
  for (const seed of [1, 2, 3]) {
    const r = go('pullup', 'floor', [quick({ top: PULL_TOP + 25 }), quick({ top: PULL_TOP + 25 }), quick({ top: PULL_TOP + 25 })], seed);
    assert.equal(counted(r), 3, `seed ${seed}: ${showReps(r.reps)}`);
    assert.equal(r.reps.length, 3, `seed ${seed}: no extra attempts`);
  }
});

for (const cam of ['front', 'rotated', 'side'] as const) {
  test(`(a) ${cam} camera: 3 full pull-ups without re-locking the arms at the bottom (elbow 125°) = 3 counted`, () => {
    for (const seed of [1, 2]) {
      const r = go('pullup', cam, [quick({ bottom: 125 }), quick({ bottom: 125 }), quick({ bottom: 125 })], seed);
      assert.equal(counted(r), 3, `seed ${seed}: ${showReps(r.reps)}`);
      assert.equal(r.reps.length, 3);
    }
  });
}

test('(a) dips, side and front: 3 back-to-back dips not locked out at the top (elbow 140°) = 3 counted', () => {
  for (const cam of ['side', 'front'] as const) {
    const r = go('dip', cam, [quick({ bottom: 140 }), quick({ bottom: 140 }), quick({ bottom: 140 })], 1);
    assert.equal(counted(r), 3, `${cam}: ${showReps(r.reps)}`);
    assert.equal(r.reps.length, 3);
  }
});

// ---------- (b) mixed full and shallow ----------

test('(b) floor camera: full, moderate, full, moderate = 4 counted; a tiny twitch among them is silent', () => {
  const r = go('pullup', 'floor', [{}, quick({ top: PULL_TOP + 25 }), {}, quick({ top: PULL_TOP + 25 })], 1);
  assert.equal(counted(r), 4, showReps(r.reps));
  assert.equal(r.reps.length, 4);
  // A 5° twitch (well under the noise floor) between full reps: no attempt for it.
  const t = go('pullup', 'floor', [{}, { top: 165 }, {}], 2);
  assert.equal(counted(t), 2, showReps(t.reps));
  assert.equal(t.reps.length, 2, 'the twitch is not an attempt');
});

// ---------- (c) walk-in: no phantom attempts ----------

const PASSERS: [string, NonNullable<Plan['passer']>][] = [
  ['walks past, arms down', { at: 0.8, dur: 1.5, dist: 0.6 }],
  ['walks past, arms up (looks like a hang)', { at: 0.8, dur: 1.5, dist: 0.6, armsUp: true }],
  ['the tracker slides onto them and back', { at: 0.8, dur: 2, dist: 0.6, slide: 0.5 }],
];
for (const kind of ['pullup', 'dip'] as const) {
  for (const cam of ['floor', 'front', 'side'] as const) {
    test(`(c) ${kind}, ${cam} camera: someone walking in front = 0 phantom attempts; reps after it still count`, () => {
      for (const [what, passer] of PASSERS) {
        const still = go(kind, cam, [], 3, { settle: 5, passer });
        assert.equal(still.reps.length, 0, `${what}: phantoms ${showReps(still.reps)}`);
        // Same, then 3 reps once the athlete has been steady again (re-arming takes ARM_MS after the body is back).
        const after = go(kind, cam, [{}, {}, {}], 3, { settle: 5, passer });
        assert.equal(counted(after), 3, `${what}: ${showReps(after.reps)}`);
        assert.equal(after.reps.length, 3, `${what}: no phantom among the reps`);
      }
    });
  }
}

// ---------- (d) tracking drop-outs ----------

test('(d) short drop-outs at the bottom (0.2 s hold, 1 s freeze) do not lose or add reps', () => {
  for (const kind of ['pullup', 'dip'] as const) {
    for (const lost of [0.2, 1]) {
      const r = go(kind, 'front', [{ lost }, { lost }, {}, {}], 1);
      assert.equal(counted(r), 4, `${kind} lost ${lost}: ${showReps(r.reps)}`);
      assert.equal(r.reps.length, 4);
    }
  }
});

test('(d) a 3 s drop-out pauses the session; counting resumes after re-arming', () => {
  for (const kind of ['pullup', 'dip'] as const) {
    const r = go(kind, 'front', [{ lost: 3, rest: 1.5 }, {}, {}], 1);
    assert.ok((r.trace ?? []).some((x) => x.sess === 'PAUSED'), `${kind}: PAUSED seen`);
    assert.equal(counted(r), 3, `${kind}: ${showReps(r.reps)}`);
    assert.equal(r.reps.length, 3);
  }
});

test('(d) losing the body for 3 s at the TOP of a rep drops that cycle: no "not counted" for it', () => {
  for (const kind of ['pullup', 'dip'] as const) {
    const r = go(kind, 'front', [{}, { lostTop: 3, rest: 1.5 }, {}, {}], 1);
    assert.equal(r.reps.filter((x) => !x.valid).length, 0, `${kind}: ${showReps(r.reps)}`);
    assert.ok(counted(r) >= 2 && counted(r) <= 3, `${kind}: the reps around it count: ${showReps(r.reps)}`);
  }
});

// ---------- (e) floor camera, wrists cut off: honest label ----------

test('(e) floor camera, bar and wrists out of the picture: counted and labelled "by your range"', () => {
  const r = go('pullup', 'floor', [{}, {}, {}], 1);
  assert.equal(counted(r), 3, showReps(r.reps));
  const cues = r.cues as { rangeBased?: boolean }[];
  assert.ok(cues.length === 3 && cues.every((c) => c.rangeBased === true), 'every rep marked range-based');
  assert.ok(r.lives.some((l) => l.rangeBased === true), 'the screen gets the label');
  assert.equal(RANGE_LABEL, 'Counted by your range (bar not in view)');
  // Front camera, wrists in view: chin-over-bar can be judged, no label.
  const f = go('pullup', 'front', [{}, {}, {}], 1);
  assert.ok(f.lives.every((l) => !l.rangeBased), 'no label when the bar is in view');
});

// ---------- (f) rotated phone ----------

test('(f) rotated phone: moderate and full pull-ups and dips count', () => {
  const p = go('pullup', 'rotated', [{}, quick({ bottom: 125 }), {}], 2);
  assert.equal(counted(p), 3, showReps(p.reps));
  const d = go('dip', 'rotated', [{}, {}, {}], 2);
  assert.equal(counted(d), 3, showReps(d.reps));
});

// ---------- (g) wobble = nothing ----------

test('(g) wobbling at the start position (±8°) for 6 s = 0 attempts, every camera', () => {
  for (const kind of ['pullup', 'dip'] as const) {
    for (const cam of Object.keys(CAMS)) {
      const r = go(kind, cam, [], 4, { settle: 6, wobble: 8 });
      assert.equal(r.reps.length, 0, `${kind} ${cam}: ${showReps(r.reps)}`);
    }
  }
});
