// Phone feedback (Dec 2026): facing the camera, "Turn sideways" stayed up the whole match and reps still counted; knee
// push-ups counted too. The phone uses the plain side-view rules (createSession with no options). SYNTHETIC landmark
// sequences (a 2D stick body, side view, 30 fps, a little noise), not recordings.
//  - a normal push-up counts; knee push-ups (shins on the floor, or feet up) do not, with one clear reason;
//  - sagging and piked hips do not count;
//  - turned towards the camera for over FACING_GATE_MS: nothing counts, one hint that fades, and comes back only after
//    being side-on again;
//  - ankles (or knees) out of view: the rep counts as APPROXIMATE (SetResult.approximate), never as a clean rep.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, declinePushup, FACING_CLEAR_MS, FACING_GATE_MS, FACING_HINT_MS, FACING_HOLD_MS, FACING_WARNING, kneePushup,
  MIN_OWN_REP_MS, MIN_REP_MS,
  pushup, REFEREES, wallPushup, widePushup, type Exercise, type Frame, type Joint, type Live } from '../index.ts';
import { matchFlags } from '../../match.ts';
import { KNEE_PUSHUP_REASON, LEGS_UNSEEN, LEG_FAULTS } from '../exercises/pushup.ts';
import { ASPECT, FPS, set } from './pushup-synth.ts';

const DT = 1000 / FPS;

function run(frames: Frame[], ex: Exercise = pushup) {
  const s = createSession(ex, ASPECT);
  const lives: Live[] = frames.map((f) => ({ ...s.push(f) }));
  return { lives, result: s.finish() };
}
const valid = (frames: Frame[], ex: Exercise = pushup) => run(frames, ex).result.reps.map((r) => r.valid);

test('thresholds: body line (shoulder-hip-knee) fails below 150°, straight legs (hip-knee-ankle) below 155°', () => {
  const [line, legs] = LEG_FAULTS;
  assert.deepEqual([line.id, line.fail, line.warn, line.bad, line.stat], ['body_line_knee', 150, 160, 'below', 'min']);
  assert.deepEqual([legs.id, legs.fail, legs.warn, legs.bad, legs.stat], ['legs_straight', 155, 165, 'below', 'min']);
  assert.equal(legs.message, KNEE_PUSHUP_REASON);
});

test('a normal push-up counts, clean (no approximate)', () => {
  const { result } = run(set(5));
  assert.deepEqual(result.reps.map((r) => [r.valid, r.reason]), Array(5).fill([true, null]));
  assert.equal(result.approximate, false);
  for (const r of result.reps) assert.ok(r.angles.legs_straight > 170 && r.angles.body_line_knee > 170, JSON.stringify(r.angles));
});

test('knee push-ups do not count: "Keep your legs straight: knee push-ups don\'t count"', () => {
  for (const legs of ['knees', 'knees_feet_up'] as const) {
    const { result } = run(set(4, () => ({ legs })));
    assert.equal(result.reps.length, 4, legs);
    for (const r of result.reps) {
      assert.equal(r.valid, false, legs);
      assert.equal(r.reason, KNEE_PUSHUP_REASON, legs);
      assert.ok(r.angles.legs_straight < 150, `${legs}: ${r.angles.legs_straight}`);
    }
  }
});

test('knee push-ups mixed into a set: only the full ones count', () => {
  assert.deepEqual(valid(set(4, (k) => ({ legs: k % 2 ? 'knees' : 'straight' }))), [true, false, true, false]);
});

test('every full push-up variant checks the legs; the kneeling one (practice only) does not', () => {
  for (const ex of [widePushup, declinePushup, REFEREES.diamond_pushup, REFEREES.knuckle_pushup, REFEREES.incline_pushup]) {
    assert.ok(ex.kind === 'reps' && ex.faults.some((f) => f.id === 'legs_straight'), ex.id);
    assert.deepEqual(valid(set(2, () => ({ legs: 'knees' })), ex), [false, false], ex.id);
  }
  assert.ok(wallPushup.kind === 'reps' && wallPushup.faults.some((f) => f.id === 'legs_straight'));
  assert.ok(REFEREES.pike_pushup.kind === 'reps' && REFEREES.pike_pushup.faults.some((f) => f.id === 'legs_straight'));
  assert.ok(!kneePushup.faults.some((f) => f.id === 'legs_straight' || f.id === 'body_line_knee'), 'knee push-up: no leg check');
  assert.deepEqual(valid(set(3, () => ({ legs: 'knees' })), kneePushup), [true, true, true]);
});

test('sagging and piked hips do not count; a slight sag counts with a lower form score', () => {
  const sag = run(set(3, () => ({ sag: 0.2 }))).result.reps;
  assert.deepEqual(sag.map((r) => r.valid), [false, false, false]);
  for (const r of sag) assert.ok(r.angles.body_line_knee < 150, `sag: ${r.angles.body_line_knee}`);
  const pike = run(set(3, () => ({ pike: 0.2 }))).result.reps;
  assert.deepEqual(pike.map((r) => r.valid), [false, false, false]);
  for (const r of pike) assert.ok(r.angles.body_line_knee < 150, `pike: ${r.angles.body_line_knee}`);
  const mild = run(set(3, () => ({ sag: 0.05 }))).result.reps;
  assert.deepEqual(mild.map((r) => r.valid), [true, true, true]);
});

test('facing the camera: no reps count (practice vs BOT too: same session), one hint that fades', () => {
  const side = valid(set(4));
  assert.deepEqual(side, [true, true, true, true], 'the same reps side-on count');
  const { lives, result } = run(set(4, () => ({}), { turned: () => true }));
  assert.equal(result.reps.length, 0, 'nothing counted, valid or not');
  const hinted = lives.filter((l) => l.sideHint === FACING_WARNING);
  assert.ok(hinted.length > 0, 'hint shown');
  assert.ok(hinted.length * DT <= FACING_HINT_MS + DT, `hint shown ${hinted.length * DT} ms, then gone`);
  assert.equal(lives.at(-1)!.sideHint, null);
  assert.ok(lives.every((l) => l.banner !== FACING_WARNING), 'no permanent red banner');
  assert.equal(lives.at(-1)!.countingPaused, true);
});

test('turning to face the camera mid-set: those reps do not count; side-on again they do; the hint comes back only then', () => {
  // rep k goes down at 1.5 + 2.2k s and is back up 1.6 s later. Reps 0-1 side-on; turned 5.9-12.0 s (reps 2-4);
  // reps 5-6 side-on; turned again from 17.0 s (rep 7, dropped once the gate closes at 18.0 s, before its lockout).
  const turnedAt = (t: number) => (t > 5900 && t < 12000) || t > 17000;
  const frames = set(8, () => ({}), { turned: turnedAt });
  const { lives, result } = run(frames);
  assert.deepEqual(result.reps.map((r) => r.valid), [true, true, true, true]);
  const hintStarts = lives.filter((l, i) => l.sideHint && !lives[i - 1]?.sideHint).length;
  assert.equal(hintStarts, 2, 'once per turn, not every frame');
  assert.ok(12000 + FACING_CLEAR_MS < 17000, 'the second turn comes after being side-on long enough');
  assert.ok(FACING_GATE_MS <= 1000);
});

test('a short glance at the camera (under the gate) does not stop counting', () => {
  const glance = (t: number) => t > 2500 && t < 2500 + FACING_GATE_MS / 2;
  assert.deepEqual(valid(set(3, () => ({}), { turned: glance })), [true, true, true]);
});

test('ankles out of view: reps count as APPROXIMATE, never clean; a battle is sent flagged', () => {
  for (const hide of [/ankle|heel|foot/, /knee|ankle|heel|foot/]) {
    const { result } = run(set(3, () => ({}), { hide }));
    assert.deepEqual(result.reps.map((r) => r.valid), [true, true, true], String(hide));
    for (const r of result.reps) assert.equal(r.reason, LEGS_UNSEEN, String(hide));
    assert.equal(result.approximate, true, String(hide));
    assert.equal(matchFlags(result.flags, result.approximate).approximate, true);
    assert.equal(result.flags.out_of_frame, 0, 'missing feet do not void the reps');
  }
});

test('feet out of view and sagging hips: the shoulder-hip-knee line still fails the rep', () => {
  const { result } = run(set(2, () => ({ sag: 0.2 }), { hide: /ankle|heel|foot/ }));
  assert.deepEqual(result.reps.map((r) => r.valid), [false, false]);
  for (const r of result.reps) assert.ok(r.angles.body_line_knee < 150, `${r.angles.body_line_knee}`);
});

test('knee push-up with the feet out of view: the body line still runs; if the knees show, the bent leg is caught', () => {
  // feet hidden but knees seen: the leg angle needs the ankle, so it is approximate (not a clean rep)
  const { result } = run(set(2, () => ({ legs: 'knees' }), { hide: /ankle|heel|foot/ }));
  for (const r of result.reps) assert.ok(!r.valid || r.reason === LEGS_UNSEEN, `${r.valid} ${r.reason}`);
  assert.equal(result.approximate, result.reps.some((r) => r.valid));
});

test('paused time is counted in the set result (facing the camera); side-on sets report 0', () => {
  assert.equal(run(set(3)).result.pausedMs, 0);
  const { result } = run(set(4, () => ({}), { turned: () => true }));
  const total = 1500 + 4 * 2200;
  // Turned from the very first frame: never seen side-on, so paused the whole set (no FACING_GATE_MS grace).
  assert.ok(result.pausedMs! >= total - 100 && result.pausedMs! <= total, String(result.pausedMs));
  // Side-on first, then turned: paused from FACING_GATE_MS after the turn (plus the smoothing delay) to the end.
  const late = run(set(4, () => ({}), { turned: (t) => t >= 1500 })).result;
  assert.ok(late.pausedMs! > total - 1500 - FACING_GATE_MS - 1000 && late.pausedMs! <= total - 1500 - FACING_GATE_MS, String(late.pausedMs));
});

// ---- 2026.12-counting-35: bounce and facing + dropout ----

/** These joints removed from the frames for which `when(t)` is true (a landmark the model did not return). */
const drop = (frames: Frame[], joints: Joint[], when: (t: number) => boolean): Frame[] =>
  frames.map((f) => (when(f.t) ? { t: f.t, j: Object.fromEntries(Object.entries(f.j).filter(([k]) => !joints.includes(k as Joint))) } : f));
const FAR: Joint[] = ['right_shoulder', 'right_hip'];

test('own rep length: the floor sits between a 0.6 s bounce and a 0.9 s legal rep, and under the gap rule', () => {
  assert.equal(MIN_OWN_REP_MS, 500);
  assert.equal(MIN_REP_MS, 800);
  assert.deepEqual(valid(set(1, undefined, {}, { secs: 0.6, rest: 1 })), [false], 'a lone 0.6 s bounce (first rep) does not count');
  assert.deepEqual(valid(set(3, undefined, {}, { secs: 0.9, rest: 0 })), [true, true, true], '0.9 s reps back to back count');
});

test('facing hold: side-on with the far shoulder and hip missing for short gaps (under FACING_HOLD_MS) loses no rep', () => {
  assert.equal(FACING_HOLD_MS, 1000);
  // missing 0.5 s of every 1.5 s
  const frames = drop(set(4), FAR, (t) => t % 1500 >= 1000);
  assert.deepEqual(valid(frames), [true, true, true, true]);
});

test('facing hold: a missing far shoulder or hip never makes a turned body side-on', () => {
  // Turned the whole set; the far shoulder and hip missing every other frame (the old check read those frames as side-on).
  const frames = drop(set(4, undefined, { turned: () => true }), FAR, (t) => Math.round(t / DT) % 2 === 1);
  const { lives, result } = run(frames);
  assert.equal(result.reps.filter((r) => r.valid).length, 0);
  assert.ok(lives.every((l) => l.debug.sideOn !== 'side'), 'never side-on');
  assert.ok(lives.slice(30).every((l) => l.countingPaused), 'not counting');
});

test('facing hold: shoulders/hips not all seen for over FACING_HOLD_MS = unknown, and unknown counts nothing', () => {
  // Side-on body, far shoulder and hip gone from 1 s on (a real risk: if the phone never sees the far side, no rep counts).
  const frames = drop(set(4), FAR, (t) => t >= 1000);
  const { lives, result } = run(frames);
  assert.equal(result.reps.filter((r) => r.valid).length, 0);
  const at = (t: number) => lives[Math.round(t / DT)];
  assert.equal(at(1000 + FACING_HOLD_MS - 100).debug.sideOn, 'side', 'held for FACING_HOLD_MS');
  assert.equal(at(1000 + FACING_HOLD_MS + 100).debug.sideOn, 'unknown');
  assert.equal(at(1000 + FACING_HOLD_MS + 100).countingPaused, true);
  // ...and when they come back side-on, counting starts again.
  const back = drop(set(4), FAR, (t) => t >= 300 && t < 1400);
  assert.deepEqual(valid(back), [true, true, true, true]);
});
