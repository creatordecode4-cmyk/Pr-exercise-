import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  angle, hipLineOffset, movingAverage, judge, judgeSet, createRepCounter,
  pushup, squat, plank, type Frame, type RepEvent,
} from '../index.ts';
import { pushupSet } from './fixtures/generate.ts';

const load = (name: string): Frame[] =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')).frames;

const GO_LOWER = pushup.faults[0].message;
const SAG = pushup.faults[1].message;
const PIKE = pushup.faults[2].message;

/** Every event must fit the rep_events table constraints. */
function assertRowShape(reps: RepEvent[]) {
  reps.forEach((r, i) => {
    assert.equal(r.rep_no, i + 1, 'rep_no is 1, 2, 3...');
    assert.ok(r.form_score >= 0 && r.form_score <= 1, 'form_score 0..1');
    assert.ok(r.reason === null || r.reason.length <= 200, 'reason fits');
    assert.ok(r.valid || r.reason, 'a flagged rep always says why');
  });
}

// ---------- geometry ----------

test('angle: right angle, straight line, degenerate', () => {
  assert.equal(Math.round(angle([1, 0, 0], [0, 0, 0], [0, 1, 0])), 90);
  assert.equal(Math.round(angle([-1, 0, 0], [0, 0, 0], [1, 0, 0])), 180);
  assert.ok(Number.isNaN(angle([0, 0, 0], [0, 0, 0], [1, 0, 0])));
});

test('hipLineOffset: sag positive, pike negative (y down), either facing', () => {
  assert.ok(hipLineOffset([0, 0, 0], [1, 0.1, 0], [2, 0, 0]) > 0);
  assert.ok(hipLineOffset([0, 0, 0], [1, -0.1, 0], [2, 0, 0]) < 0);
  assert.ok(hipLineOffset([2, 0, 0], [1, 0.1, 0], [0, 0, 0]) > 0);
});

test('movingAverage averages the last n values', () => {
  const avg = movingAverage(3);
  assert.deepEqual([3, 6, 9, 12].map(avg), [3, 4.5, 6, 9]);
});

test('judge: ok below warn, graded penalty in between, fail past fail', () => {
  const f = { ...pushup.faults[1] }; // hip_sag: warn 0.04, fail 0.08, bad above
  assert.deepEqual(judge(f, 0.02), { failed: false, penalty: 0 });
  const mid = judge(f, 0.06);
  assert.equal(mid.failed, false);
  assert.ok(Math.abs(mid.penalty - 0.25) < 1e-9);
  assert.deepEqual(judge(f, 0.09), { failed: true, penalty: 0.5 });
  const below = { ...squat.faults[0] }; // hip_below_knee: warn 0.1, fail 0, bad below
  assert.equal(judge(below, 0.2).penalty, 0);
  assert.ok(judge(below, -0.1).failed);
});

// ---------- push-up fixtures ----------

test('clean push-up set: 10 valid reps, full depth, near-perfect form', () => {
  const reps = judgeSet(pushup, load('pushup_clean'));
  assertRowShape(reps);
  assert.equal(reps.length, 10);
  for (const r of reps) {
    assert.ok(r.valid);
    assert.equal(r.reason, null);
    assert.ok(r.form_score >= 0.95);
    assert.ok(r.angles.elbow_min <= 90);
  }
});

test('half reps: counted as attempts, none valid, reason says go lower', () => {
  const reps = judgeSet(pushup, load('pushup_half_reps'));
  assertRowShape(reps);
  assert.equal(reps.length, 5);
  for (const r of reps) {
    assert.equal(r.valid, false);
    assert.equal(r.reason, GO_LOWER);
  }
});

test('sagging hips: heavy sag does not count, mild sag counts with lower score', () => {
  const reps = judgeSet(pushup, load('pushup_sagging_hips'));
  assertRowShape(reps);
  assert.deepEqual(reps.map((r) => r.valid), [false, false, false, true, true]);
  for (const r of reps) assert.equal(r.reason, SAG);
  for (const r of reps.slice(3)) assert.ok(r.form_score > 0.6 && r.form_score < 0.95);
});

test('piked hips are flagged with their own reason', () => {
  const reps = judgeSet(pushup, pushupSet([{ bottom: 75, sag: -0.2 }, { bottom: 75, sag: -0.2 }], 21));
  assert.equal(reps.length, 2);
  for (const r of reps) assert.equal(r.reason, PIKE);
  assert.ok(reps.every((r) => !r.valid));
});

test('no lockout: going down again without straightening the arms is flagged', () => {
  // rep 1 comes up only to 135°, then rep 2 starts; rep 2 locks out.
  const reps = judgeSet(pushup, pushupSet([{ bottom: 75, top: 135 }, { bottom: 75 }], 22));
  assert.equal(reps.length, 2);
  assert.equal(reps[0].valid, false);
  assert.equal(reps[0].reason, pushup.primary.lockoutMessage);
  assert.equal(reps[1].valid, true);
});

test('jittery noise: only the one real rep counts', () => {
  const frames = load('jittery_noise');
  const reps = judgeSet(pushup, frames);
  assert.equal(reps.length, 1);
  assert.equal(reps[0].valid, true);
  // Same frames without hysteresis: the shaky bottom hold turns into fake reps.
  const noHysteresis = { ...pushup, primary: { ...pushup.primary, hysteresis: 0 } };
  assert.ok(judgeSet(noHysteresis, frames).length > 1, 'hysteresis is what prevents extra reps');
});

test('starting mid-rep (already at the bottom) does not count a rep', () => {
  const frames = load('pushup_clean');
  const firstBottom = frames.findIndex((_, i) => i > 30 && frames[i].j.left_shoulder![1] > -0.4);
  const reps = judgeSet(pushup, frames.slice(firstBottom));
  assert.equal(reps.length, 9);
});

test('frames with missing joints: hidden wrists are bridged, a hidden shoulder is skipped, count is unaffected', () => {
  const noWrists = load('pushup_clean').map((f, i) =>
    i % 7 === 0 ? { ...f, j: { ...f.j, left_wrist: undefined, right_wrist: undefined } } : f,
  );
  const a = createRepCounter(pushup);
  assert.equal(noWrists.map((f) => a.push(f)).filter(Boolean).length, 10);
  assert.equal(a.skipped, 1, 'only the very first frame: arm lengths are not known yet');

  const noShoulders = load('pushup_clean').map((f, i) =>
    i % 7 === 0 ? { ...f, j: { ...f.j, left_shoulder: undefined, right_shoulder: undefined } } : f,
  );
  const b = createRepCounter(pushup);
  assert.equal(noShoulders.map((f) => b.push(f)).filter(Boolean).length, 10);
  assert.ok(b.skipped > 50);
});

// ---------- squat fixtures ----------

test('clean squats: 8 valid, hips below knees', () => {
  const reps = judgeSet(squat, load('squat_clean'));
  assertRowShape(reps);
  assert.equal(reps.length, 8);
  for (const r of reps) {
    assert.ok(r.valid);
    assert.ok(r.angles.hip_below_knee > 0);
    assert.ok(r.form_score >= 0.95);
  }
});

test('squat faults (side view): shallow and heels up each named in plain words', () => {
  const reps = judgeSet(squat, load('squat_faults'));
  assertRowShape(reps);
  const [shallow, heels] = squat.faults.map((f) => f.message);
  assert.deepEqual(reps.map((r) => r.reason), [shallow, shallow, heels, heels]);
  assert.ok(reps.every((r) => !r.valid));
});

// ---------- plank ----------

test('plank: 2 s of good hold = 1 rep; sagging time becomes flagged reps', () => {
  const reps = judgeSet(plank, load('plank_hold')); // 21 s good + 7 s sag
  assertRowShape(reps);
  const valid = reps.filter((r) => r.valid);
  const flagged = reps.filter((r) => !r.valid);
  assert.equal(valid.length, 10);
  assert.equal(flagged.length, 3);
  assert.ok(flagged.every((r) => r.reason === plank.faults[0].message));
  assert.ok(valid.every((r) => r.form_score >= 0.95));
});
