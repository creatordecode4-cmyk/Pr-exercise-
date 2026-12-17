// Pull-ups with the phone close and low (the user's report: phone on the floor, shoulders / elbows / head cut off at
// the top). SYNTHETIC ONLY: stick bodies through a pinhole camera (tests/cycle-cam.ts), noise 0.004 picture heights.
// Counted / missed / phantom / double per camera are reported as diagnostics. Count tier = the client-side label.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countTier } from '../index.ts';
import { BACK_CAMS, CAMS, cameraSet, runCam, type CamPose, type Plan, type Rep, type Shot } from './cycle-cam.ts';

const CAMS_LOW: Record<string, CamPose> = { floor: CAMS.floor.pullup, backLow: BACK_CAMS.wristsCut, close: CAMS.close.pullup };
const SEEDS = [1, 2, 3];

function run(cam: CamPose, reps: Rep[], seed: number, shot: Partial<Shot> = {}, plan: Plan = {}) {
  const r = runCam('pullup', cameraSet('pullup', reps, { cam, seed, ears: true, jitter: 0.004, ...shot }, plan), cam.aspect ?? 9 / 16);
  const counted = r.reps.filter((x) => x.valid).length;
  return {
    counted, attempts: r.reps.length, missed: Math.max(0, reps.length - counted), phantom: Math.max(0, r.reps.length - reps.length),
    tier: countTier({ rangeBased: r.lives.some((l) => l.rangeBased) }),
  };
}

test('cut at the top (phone on the floor in front, or low behind): 4 pull-ups -> 4, labelled approximate', (t) => {
  for (const cam of ['floor', 'backLow'] as const) for (const seed of SEEDS) {
    const o = run(CAMS_LOW[cam], [{}, {}, {}, {}], seed);
    t.diagnostic(`${cam} seed ${seed}: counted ${o.counted}, missed ${o.missed}, phantom ${o.phantom} (${o.tier})`);
    assert.equal(o.counted, 4, `${cam} seed ${seed}`);
    assert.equal(o.phantom, 0);
    assert.equal(o.tier, 'approximate', 'counted by body position, not chin over bar');
  }
});

test('3 shallow pull-ups with the top cut off -> 3 (range-based counting)', () => {
  for (const cam of ['floor', 'backLow'] as const) for (const seed of SEEDS) {
    const o = run(CAMS_LOW[cam], [{ top: 85 }, { top: 85 }, { top: 85 }], seed);
    assert.equal(o.counted, 3, `${cam} seed ${seed}`);
  }
});

test('no pull-ups: walking about, or the phone knocked while hanging -> 0 attempts, every camera', () => {
  for (const [cam, pose] of Object.entries(CAMS_LOW)) for (const seed of SEEDS) {
    assert.equal(run(pose, [], seed, {}, { walk: 6 }).attempts, 0, `${cam} walk seed ${seed}`);
    assert.equal(run(pose, [], seed, {}, { phoneAt: 1, phoneShift: [0.2, 0.15, 0], settle: 4 }).attempts, 0, `${cam} phone moved seed ${seed}`);
  }
});

test('landmarks lost and found at the top or at the bottom: no double count', () => {
  for (const [cam, pose] of Object.entries(CAMS_LOW)) for (const seed of SEEDS) {
    const o = run(pose, [{ lostTop: 0.4 }, { lost: 0.5 }, { lostTop: 0.3 }, {}], seed);
    assert.equal(o.phantom, 0, `${cam} seed ${seed}`);
    assert.equal(o.counted, 4, `${cam} seed ${seed}`);
  }
});

test('known limit (synthetic): a silhouette (backlit, joints flickering 0.35-0.75) misses reps, never invents one', (t) => {
  for (const [cam, pose] of Object.entries(CAMS_LOW)) for (const seed of SEEDS) {
    const o = run(pose, [{}, {}, {}, {}], seed, { dim: { lo: 0.35, hi: 0.75 } });
    t.diagnostic(`${cam} seed ${seed}: counted ${o.counted}/4, phantom ${o.phantom}`);
    assert.equal(o.phantom, 0);
  }
});

test('known limit (synthetic): close upright phone (1 m, shoulder height) sees the elbows, so shallow reps are judged strictly and NOT counted', () => {
  for (const seed of SEEDS) {
    const o = run(CAMS_LOW.close, [{ top: 85 }, { top: 85 }, { top: 85 }], seed);
    assert.equal(o.phantom, 0);
    assert.equal(o.counted, 0, `seed ${seed}`);
  }
});
