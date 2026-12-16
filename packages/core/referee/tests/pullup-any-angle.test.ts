// Pull-ups and dips from ANY camera angle and distance (support/cycle.ts createMotionModel).
// SYNTHETIC: a 3D stick body seen through a pinhole phone camera (tests/cycle-cam.ts), not recordings of people.
//
// The real-video failure (Dec 2026): phone on the floor ~1 m away looking up, bar and hands cut off at the top. The
// screen said "Hang from the bar with straight arms to start" for 20 s and counted 0 reps: the READY gate needed the
// wrists in view and straight arms. The first test pins down that the floor frames really lack the wrists at the hang.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIP_REASONS, PLACE_TIP, PULLUP_REASONS, SUPPORT, type Frame } from '../index.ts';
import { CAMS, PULL_TOP, cameraSet, runCam, showReps, type Plan, type Rep } from './cycle-cam.ts';

const FOUR: Rep[] = [{}, {}, {}, {}];
const KINDS = ['pullup', 'dip'] as const;
const aspectOf = (cam: string, kind: 'pullup' | 'dip') => CAMS[cam][kind].aspect ?? 9 / 16;
const go = (kind: 'pullup' | 'dip', cam: string, reps: Rep[], seed = 1, plan: Plan = {}, no3d = false) =>
  runCam(kind, cameraSet(kind, reps, { cam: CAMS[cam][kind], seed, no3d }, plan), aspectOf(cam, kind));
const seen = (f: Frame, j: keyof Frame['j']) => (f.j[j]?.[3] ?? 0) >= 0.5;

// ---------- the cause ----------

test('cause: from the floor the wrists are out of the picture at the dead hang (the old READY gate needed them)', () => {
  const frames = cameraSet('pullup', FOUR, { cam: CAMS.floor.pullup, seed: 1 });
  // The settle (hanging still before the first rep) starts ~1.6 s in and lasts 2.2 s.
  const hang = frames.filter((f) => f.t > 2000 && f.t < 3600);
  assert.ok(hang.every((f) => !seen(f, 'left_wrist') && !seen(f, 'right_wrist')), 'wrists are cut off at the hang');
  assert.ok(hang.every((f) => seen(f, 'left_shoulder') && seen(f, 'left_elbow')), 'shoulders and elbows are in view');
  // Same frames, new model: counted.
  const { reps } = runCam('pullup', frames, aspectOf('floor', 'pullup'));
  assert.equal(showReps(reps), JSON.stringify(FOUR.map(() => [true, null])));
});

// ---------- 4 clean reps = exactly 4 counted, every camera ----------

for (const kind of KINDS) {
  for (const cam of Object.keys(CAMS)) {
    test(`${kind}, ${cam} camera: 4 clean reps = exactly 4 counted, 0 extra attempts (3 noise seeds)`, () => {
      for (const seed of [1, 2, 3]) {
        const { reps } = go(kind, cam, FOUR, seed);
        assert.equal(showReps(reps), JSON.stringify(FOUR.map(() => [true, null])), `seed ${seed}`);
      }
    });
  }
}

// ---------- no phantom attempts: still, wobble, getting on/off, walking, moving the phone ----------

const PHANTOMS: [string, Plan][] = [
  ['just hanging / holding still', { settle: 6 }],
  ['small wobbles at the start position', { settle: 6, wobble: 6 }],
  ['walking about in front of the phone first', { walk: 4 }],
  ['standing a while, then on and off quickly', { stand: 4, settle: 0.3 }],
  ['the phone is moved (adjusted) while hanging', { settle: 5, phoneAt: 1.5 }],
  ['the phone is knocked sideways and down', { settle: 5, phoneAt: 2, phoneShift: [0.3, -0.15, 0.1] }],
];
for (const kind of KINDS) {
  for (const cam of Object.keys(CAMS)) {
    test(`${kind}, ${cam} camera: no attempts and no "not counted" without a rep`, () => {
      for (const [what, plan] of PHANTOMS) {
        const { reps, trace } = go(kind, cam, [], 3, plan);
        assert.equal(reps.length, 0, `${what}: ${showReps(reps)}`);
        assert.ok(!(trace ?? []).some((r) => r.state === 'NOT_COUNTED'), `${what}: a "not counted" was shown`);
      }
    });
  }
}

// ---------- partials ----------

// Floor camera: the bar and the wrists are out of the picture, so pull-ups are counted by the person's own range
// (TRACK.COUNT_FRAC of R_ref): a 3/4 pull counts there, a smaller one gets ONE "partial" tip, a tiny one is silent.
test('pull-up, floor camera (bar not in view, range-based): 3/4 pull counts, a smaller one = ONE "partial" tip, tiny = silent', () => {
  for (const seed of [1, 2, 3]) {
    assert.equal(showReps(go('pullup', 'floor', [{}, { top: PULL_TOP + 25 }, {}], seed).reps), JSON.stringify([[true, null], [true, null], [true, null]]), `seed ${seed}`);
    assert.equal(showReps(go('pullup', 'floor', [{}, { top: PULL_TOP + 75 }, {}], seed).reps), JSON.stringify([[true, null], [true, null]]), `seed ${seed}`);
  }
  for (const seed of [1, 3]) {
    assert.equal(showReps(go('pullup', 'floor', [{}, { top: PULL_TOP + 55 }, {}], seed).reps), JSON.stringify([[true, null], [false, PULLUP_REASONS.partial], [true, null]]), `seed ${seed}`);
  }
});

for (const cam of Object.keys(CAMS).filter((c) => c !== 'floor')) {
  test(`pull-up, ${cam} camera: a partial pull = ONE "not counted" with the tip; a small one is silent`, () => {
    // Elbow 25° short of the top: about 3/4 of the way.
    const partial = go('pullup', cam, [{}, { top: PULL_TOP + 25 }, {}], 2).reps;
    // Seen from behind the chin and the bar cannot be judged (back-low PR): counted by the person's own range, never a
    // chin reason. 3/4 of the way is over COUNT_FRAC of the range, so it counts, like a wristless floor view.
    const mid = cam === 'back' ? [true, null] : [false, PULLUP_REASONS.chin];
    assert.equal(showReps(partial), JSON.stringify([[true, null], mid, [true, null]]));
    // Elbow 75° short: under 60% of the way, no attempt at all.
    const small = go('pullup', cam, [{}, { top: PULL_TOP + 75 }, {}], 2).reps;
    assert.equal(showReps(small), JSON.stringify([[true, null], [true, null]]));
  });
}

for (const cam of ['floor', 'front', 'side', 'rotated', 'back']) {
  test(`dip, ${cam} camera: a half dip (115°) = ONE "not counted" "Go lower"; a small one (145°) is silent`, () => {
    const partial = go('dip', cam, [{}, { top: 115 }, {}], 2).reps;
    assert.equal(showReps(partial), JSON.stringify([[true, null], [false, DIP_REASONS.shallow], [true, null]]));
    const small = go('dip', cam, [{}, { top: 145 }, {}], 2).reps;
    assert.equal(showReps(small), JSON.stringify([[true, null], [true, null]]));
  });
}

test('dip, close camera (hands cut off): half and small dips never add an attempt or spoil the next dip', () => {
  // Known limit, measured: from 1 m with the hands out of the picture the 115° half dip reads under 60% (silent)
  // instead of "Go lower". It never adds a "not counted" and the clean dips around it still count.
  for (const top of [115, 145]) {
    const { reps } = go('dip', 'close', [{}, { top }, {}], 2);
    assert.equal(showReps(reps), JSON.stringify([[true, null], [true, null]]), `top ${top}`);
  }
});

// ---------- placement ----------

test('shoulders and elbows not in view: the tip says to move the phone, never "hang to start"', () => {
  const cam = CAMS.floor.pullup;
  const frames = cameraSet('pullup', [{}], { cam, seed: 1 }).map((f) => ({
    ...f,
    j: Object.fromEntries(Object.entries(f.j).map(([k, v]) => [k, /elbow/.test(k) ? [v![0], v![1], v![2], 0.1] : v])) as Frame['j'],
  }));
  const r = runCam('pullup', frames, aspectOf('floor', 'pullup'));
  assert.equal(r.reps.length, 0);
  const hanging = r.lives.filter((_, i) => frames[i].t > 2400 && frames[i].t < 3600);
  assert.ok(hanging.every((l) => l.tip === PLACE_TIP), JSON.stringify([...new Set(hanging.map((l) => l.tip))]));
});

test('hanging and in view (floor camera, no wrists): READY within ~1.5 s of settling, never stuck on "hang to start"', () => {
  const frames = cameraSet('pullup', FOUR, { cam: CAMS.floor.pullup, seed: 1 });
  const { lives } = runCam('pullup', frames, aspectOf('floor', 'pullup'));
  // The trace keeps only the last frames: the live phase says when READY came (waiting = NOT_READY).
  const i = lives.findIndex((l) => l.phase !== 'waiting');
  assert.ok(i >= 0, 'never got READY');
  // Settling starts ~1.6 s in (1 s standing, 0.6 s getting on, 0.4 s settling); READY needs ~0.7 s still + 0.3 s.
  assert.ok(frames[i].t < 1600 + 400 + 1500, `READY at ${frames[i].t} ms`);
});

// ---------- the 2D fallback (no 3D world landmarks) ----------

test('without 3D landmarks: pull-ups still count from every camera; dips everywhere but from the floor', () => {
  for (const kind of KINDS) {
    for (const cam of Object.keys(CAMS)) {
      const { reps } = go(kind, cam, FOUR, 1, {}, true);
      if (kind === 'dip' && cam === 'floor') {
        // Known limit, measured: seen from below, a dip hardly moves the shoulders in the picture (they drop and lean
        // toward the camera) and the 2D arm signal barely changes. Without 3D nothing is counted, and nothing false.
        assert.equal(reps.length, 0, showReps(reps));
      } else assert.equal(showReps(reps), JSON.stringify(FOUR.map(() => [true, null])), `${kind} ${cam}`);
    }
  }
});

// ---------- debug fields ----------

test('?debug=1 trace rows carry the baseline, the axis, displacement against the threshold and the state', () => {
  const { trace } = go('pullup', 'side', FOUR, 1);
  const moving = (trace ?? []).filter((r) => r.state === 'MOVING');
  assert.ok(moving.length > 0);
  for (const r of moving) {
    assert.ok(r.base !== null && r.axis !== null && r.unit !== null && r.disp !== null, JSON.stringify(r));
    assert.equal(r.top, SUPPORT.PULLUP.TOP);
  }
});
