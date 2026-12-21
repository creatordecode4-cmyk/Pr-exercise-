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
import { createSession, declinePushup, FACING_CLEAR_MS, FACING_GATE_MS, FACING_HINT_MS, FACING_WARNING, kneePushup,
  pushup, REFEREES, wallPushup, widePushup, type Exercise, type Frame, type Joint, type Live } from '../index.ts';
import { matchFlags } from '../../match.ts';
import { KNEE_PUSHUP_REASON, LEGS_UNSEEN, LEG_FAULTS } from '../exercises/pushup.ts';
import { rng } from './rep-synth.ts';

const FPS = 30, DT = 1000 / FPS, RAD = Math.PI / 180;
const UPPER = 0.33, FORE = 0.29;
const ASPECT = 16 / 9;
type P = [number, number]; // metres: x forward (head to the right), y up from the floor
type Legs = 'straight' | 'knees' | 'knees_feet_up';
type Shape = { legs?: Legs; sag?: number; pike?: number };

/** Push-up body at an elbow angle. sag / pike: the hips this far below / above the straight line (m). */
function body(elbowDeg: number, o: Shape): Record<string, P> {
  const d = Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(elbowDeg * RAD));
  const W: P = [0, 0], S: P = [0, d];
  const alpha = Math.acos((FORE ** 2 + d * d - UPPER ** 2) / (2 * FORE * d));
  const E: P = [FORE * Math.cos(Math.PI / 2 + alpha), FORE * Math.sin(Math.PI / 2 + alpha)];
  const along = (a: P, b: P, k: number): P => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  let H: P, K: P, A: P;
  const legs = o.legs ?? 'straight';
  if (legs === 'straight') {
    A = [-Math.sqrt(1.4 ** 2 - (d - 0.08) ** 2), 0.08];
    H = along(S, A, 0.5 / 1.4); K = along(S, A, 0.95 / 1.4);
  } else {
    // On the knees: knees on the floor 0.95 m behind the shoulders; shins along the floor, or feet up in the air.
    K = [-Math.sqrt(0.95 ** 2 - (d - 0.05) ** 2), 0.05];
    H = along(S, K, 0.5 / 0.95);
    A = legs === 'knees' ? [K[0] - 0.42, 0.06] : [K[0] - 0.2, 0.42];
  }
  const dy = (o.pike ?? 0) - (o.sag ?? 0);
  H = [H[0], H[1] + dy]; K = [K[0], K[1] + dy / 2];
  return { shoulder: S, elbow: E, wrist: W, hip: H, knee: K, ankle: A, heel: [A[0] - 0.02, A[1] - 0.04], foot_index: [A[0] + 0.03, A[1] - 0.07], nose: [S[0] + 0.2, S[1] - 0.04] };
}

type Cam = { turned?: (t: number) => boolean; hide?: RegExp; seed?: number };
/** Side view, landscape picture. `turned`: the torso turned towards the camera (shoulders and hips apart in the picture). */
function frame(t: number, b: Record<string, P>, cam: Cam, n: () => number): Frame {
  const j: Frame['j'] = {};
  const turn = cam.turned?.(t) ?? false;
  for (const [part, [x, y]] of Object.entries(b)) {
    const px = 0.95 + 0.36 * x, py = 0.8 - 0.36 * y;
    for (const side of part === 'nose' ? [''] : ['left_', 'right_']) {
      const name = `${side}${part}` as Joint;
      // Facing the camera: the far shoulder and hip show up well apart from the near ones (shoulder width / torso > 0.6).
      const off = turn && side === 'right_' && (part === 'shoulder' || part === 'hip') ? 0.12 : 0;
      const vis = cam.hide?.test(part) ? 0.2 : 0.95;
      j[name] = [px + 0.002 * n(), py + off + 0.002 * n(), 0, vis];
    }
  }
  return { t: Math.round(t), j };
}

/** 1.5 s at the top, then reps to an 80° elbow (1.6 s each, 0.6 s rest at the top). `shape(k)` per rep. */
function set(reps: number, shape: (k: number) => Shape = () => ({}), cam: Cam = {}): Frame[] {
  const n = rng(cam.seed ?? 3);
  const out: Frame[] = [];
  let t = 0;
  const emit = (a: number, s: Shape) => { out.push(frame(t, body(a, s), cam, n)); t += DT; };
  for (let i = 0; i < 45; i++) emit(170, shape(0));
  for (let k = 0; k < reps; k++) {
    const m = Math.round(1.6 * FPS);
    for (let i = 1; i <= m; i++) emit(170 - (90 * (1 - Math.cos((2 * Math.PI * i) / m))) / 2, shape(k));
    for (let i = 0; i < 18; i++) emit(170, shape(k));
  }
  return out;
}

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
  // paused from FACING_GATE_MS after the turn (plus the smoothing delay) to the end of the set
  assert.ok(result.pausedMs! > total - FACING_GATE_MS - 1000 && result.pausedMs! <= total - FACING_GATE_MS, String(result.pausedMs));
});
