// Knee push-ups (Dec 2026 feedback: they were counted as full push-ups). SYNTHETIC landmark sequences, not recordings.
//  - Legs genuinely in the picture (side view, or facing a phone on the floor about 2 m away): a knee on the floor
//    voids a FULL push-up with one clear message; a full push-up still counts.
//  - The "Knee push-up" practice exercise counts the same movement, with no knee penalty, and is never saved.
// Body: arm 0.62 m (upper 0.33, fore 0.29), torso 0.5, thigh 0.45, legs 0.9, shoulders 0.4 wide (as close-mode.test.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSaveCameraSet, findExercise } from '../../catalog.ts';
import { CHEAT_MESSAGES, createSession, createSupportJudge, KNEE_PUSHUP_STRICT, kneePushup, lowerBodySeen, poseView, pushup, REFEREES, SUPPORT, summarize, trustedView } from '../index.ts';
import type { Exercise, Frame, Joint, Landmark, RepEvent, Vec } from '../types.ts';

const FPS = 30, DT = 1000 / FPS, RAD = Math.PI / 180;
const UPPER = 0.33, FORE = 0.29;
const ASPECT = 9 / 16;
type B = [number, number, number];
type Body = Partial<Record<Joint, B>>;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
}

/**
 * Push-up body at an elbow angle, wrists on the floor under the shoulders. Full: feet on the floor 1.4 m behind the
 * shoulders (knees about 0.25 m up at the top). Knees: knees on the floor 0.95 m behind (the pivot), shins on the floor.
 * `kneeLift` raises the knees off the floor (m) to test the hysteresis edge.
 */
function body(elbowDeg: number, knees: boolean, kneeLift = 0): Body {
  const d = Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(elbowDeg * RAD));
  const S = [0, d], W = [0, 0];
  const alpha = Math.acos((FORE ** 2 + d * d - UPPER ** 2) / (2 * FORE * d));
  const E = [W[0] + FORE * Math.cos(Math.PI / 2 + alpha), W[1] + FORE * Math.sin(Math.PI / 2 + alpha)];
  let H: number[], K: number[], A: number[];
  if (knees) {
    const ky = 0.05 + kneeLift;
    K = [S[0] - Math.sqrt(0.95 ** 2 - (S[1] - ky) ** 2), ky];
    H = [S[0] + (K[0] - S[0]) * (0.5 / 0.95), S[1] + (K[1] - S[1]) * (0.5 / 0.95)];
    A = [K[0] - 0.42, 0.06];
  } else {
    A = [S[0] - Math.sqrt(1.4 ** 2 - (S[1] - 0.08) ** 2), 0.08];
    const at = (k: number) => [S[0] + (A[0] - S[0]) * k, S[1] + (A[1] - S[1]) * k];
    H = at(0.5 / 1.4); K = at(0.95 / 1.4);
  }
  const nose: B = [S[0] + 0.2, S[1] - 0.04, 0];
  const b: Body = { nose, left_eye: [nose[0] - 0.02, nose[1] + 0.03, 0.032], right_eye: [nose[0] - 0.02, nose[1] + 0.03, -0.032] };
  const put = (part: string, p: number[], l: number) => { b[`left_${part}` as Joint] = [p[0], p[1], l]; b[`right_${part}` as Joint] = [p[0], p[1], -l]; };
  put('shoulder', S, 0.2); put('elbow', E, 0.23); put('wrist', W, 0.25);
  put('hip', H, 0.12); put('knee', K, 0.1); put('ankle', A, 0.1); put('heel', [A[0] - 0.02, 0.04], 0.1); put('foot_index', [A[0] + 0.03, 0.01], 0.1);
  return b;
}

type Cam = 'side' | 'front';
/** side: orthographic from the person's left. front: pinhole on the floor 2.2 m ahead of the hands, facing them. */
function shoot(t: number, b: Body, cam: Cam, n: () => number, vis: (j: Joint) => number): Frame {
  const j: Frame['j'] = {}, w: NonNullable<Frame['w']> = {};
  const origin = [0, 1, 2].map((i) => (b.left_hip![i] + b.right_hip![i]) / 2);
  for (const [name, p] of Object.entries(b) as [Joint, B][]) {
    let x: number, y: number;
    if (cam === 'side') { x = 0.45 + 0.28 * p[0]; y = 0.8 - 0.28 * p[1]; }
    else { const depth = 2.2 - p[0]; x = ASPECT / 2 - (0.8 * p[2]) / depth; y = 0.7 - (0.8 * (p[1] - 0.1)) / depth; }
    j[name] = [x + 0.002 * n(), y + 0.002 * n(), 0, vis(name)] as Landmark;
    const r = p.map((v, i) => v - origin[i]);
    w[name] = (cam === 'side' ? [r[0], -r[1], -r[2]] : [-r[2], -r[1], -r[0]]) as Vec;
  }
  return { t: Math.round(t), j, w };
}

type Opts = { knees?: boolean; cam?: Cam; seed?: number; vis?: (j: Joint) => number; kneeLift?: (k: number) => number };
/** 1.5 s at the top, then `n` reps of 1.6 s to an 80° elbow, with a short pause at the top. */
function set(n: number, o: Opts = {}): Frame[] {
  const r = rng(o.seed ?? 1);
  const out: Frame[] = [];
  let t = 0, k = 0;
  const push = (a: number) => { out.push(shoot(t, body(a, o.knees ?? false, o.kneeLift?.(k) ?? 0), o.cam ?? 'side', r, o.vis ?? (() => 0.95))); t += DT; k++; };
  for (let i = 0; i < 1.5 * FPS; i++) push(170);
  for (let i = 0; i < n; i++) {
    const frames = Math.round(1.6 * FPS);
    for (let f = 1; f <= frames; f++) push(170 - (90 * (1 - Math.cos((2 * Math.PI * f) / frames))) / 2);
    for (let f = 0; f < 12; f++) push(170);
  }
  return out;
}

function run(ex: Exercise, frames: Frame[]) {
  const s = createSession(ex, ASPECT, { anyAngle: true, support: true });
  const lives = frames.map((f) => s.push(f));
  return { result: s.finish(), lives };
}
const show = (reps: { valid: boolean; reason: string | null }[]) => JSON.stringify(reps.map((r) => [r.valid, r.reason]));

for (const cam of ['side', 'front'] as const) {
  test(`knee check, ${cam} view, legs seen: the scene really has the legs in the picture`, () => {
    for (const knees of [false, true]) assert.equal(lowerBodySeen(set(0, { cam, knees })[0], ASPECT), true, `knees ${knees}`);
  });

  test(`knee check, ${cam} view, legs seen: a FULL push-up counts, with no knee message`, () => {
    const { result, lives } = run(pushup, set(6, { cam }));
    assert.equal(result.reps.length, 6, show(result.reps));
    assert.ok(result.reps.every((r) => r.valid && r.reason !== KNEE_PUSHUP_STRICT), show(result.reps));
    assert.ok(lives.every((l) => l.banner !== KNEE_PUSHUP_STRICT));
    assert.equal(result.unverified, null);
  });

  test(`knee check, ${cam} view, legs seen: a KNEE push-up is NOT counted as a full push-up, with the switch message`, () => {
    const { result, lives } = run(pushup, set(4, { cam, knees: true }));
    assert.equal(result.reps.length, 4, show(result.reps));
    assert.ok(result.reps.every((r) => !r.valid && r.reason === KNEE_PUSHUP_STRICT), show(result.reps));
    assert.ok(lives.some((l) => l.banner === KNEE_PUSHUP_STRICT && l.level === 'bad'), 'said live, in red');
    const sum = summarize(result);
    assert.equal(sum.valid, 0);
    assert.deepEqual(sum.flagged[0], { rep: 1, what: 'Knee push-up detected', fix: 'this does not count as a full push-up. Switch to Knee push-up for practice.' });
  });

  test(`knee push-up exercise, ${cam} view: the same knee push-ups all count, no knee penalty or tip`, () => {
    const { result } = run(kneePushup, set(4, { cam, knees: true }));
    assert.equal(result.reps.length, 4, show(result.reps));
    assert.ok(result.reps.every((r) => r.valid), show(result.reps));
    const knee = [KNEE_PUSHUP_STRICT, CHEAT_MESSAGES.knees_down.weak, CHEAT_MESSAGES.knees_down.strong];
    assert.ok(result.reps.every((r) => !knee.includes(r.reason ?? '')), show(result.reps));
  });
}

test('knee check: legs NOT genuinely seen (knees below the trust confidence) never voids a rep', () => {
  // Loose trousers: the legs are there but unsure. The strict check does not run; the old torso-angle tip may.
  const unsure = (j: Joint) => (/_(knee|ankle|heel|foot_index)$/.test(j) ? 0.55 : 0.95);
  const { result } = run(pushup, set(4, { knees: true, vis: unsure }));
  assert.equal(result.reps.length, 4, show(result.reps));
  assert.ok(result.reps.every((r) => r.valid && r.reason !== KNEE_PUSHUP_STRICT), show(result.reps));
});

test('knee check: a knee touching down for 3 frames at the top is not enough (needs FRAMES in a row)', () => {
  assert.ok(SUPPORT.PUSHUP.KNEE_STRICT.FRAMES > 3);
  // Full push-ups; around each rep start the knees dip to the floor for 3 frames only.
  const blip = (k: number) => (k % 60 >= 40 && k % 60 < 43 ? -0.2 : 0);
  const frames = set(4, { seed: 3 }).map((f, k) => {
    if (blip(k) === 0) return f;
    const g = structuredClone(f);
    for (const s of ['left', 'right'] as const) { g.j[`${s}_knee`]![1] = g.j[`${s}_wrist`]![1]; g.w![`${s}_knee`]![1] = g.w![`${s}_wrist`]![1]; }
    return g;
  });
  const { result } = run(pushup, frames);
  assert.ok(result.reps.every((r) => r.valid), show(result.reps));
});

test('knee check: hysteresis: a knee hovering between DOWN and UP after touching down stays "down"', () => {
  // Knee push-ups, but the knees hover just above the floor at a share between DOWN (0.2) and UP (0.27): once down
  // (first rep from the floor), the hovering never clears it, so no rep flips to counted.
  const lift = (k: number) => (k < 2 * FPS ? 0 : 0.1); // knee 0.15 m up: share about 0.24
  const { result } = run(pushup, set(3, { knees: true, kneeLift: lift }));
  assert.equal(result.reps.length, 3, show(result.reps));
  assert.ok(result.reps.every((r) => !r.valid && r.reason === KNEE_PUSHUP_STRICT), show(result.reps));
});

test('knee check: runs ONLY when the legs are genuinely in the picture (legsSeen), even with confident knee points', () => {
  // The real model can put confident knees inside the picture when the legs are out of it (crumpled on the torso).
  // The session passes lowerBodySeen; with it false the judge must not use the knee at all.
  const frames = set(1, { knees: true });
  const rep: RepEvent = { rep_no: 1, valid: true, reason: null, form_score: 1, angles: {} };
  for (const legsSeen of [false, true]) {
    const judge = createSupportJudge(pushup, pushup.support!);
    for (const f of frames) judge.push(trustedView(poseView(f), pushup.support!.inferable), f.t, 'up', 170, legsSeen);
    const out = judge.endRep(rep);
    assert.equal(out.reason === KNEE_PUSHUP_STRICT, legsSeen, `legsSeen ${legsSeen}: ${out.reason}`);
    assert.equal(out.valid, !legsSeen);
  }
});

test('knee push-up in the catalog: practice only (no dbId), never saved, judged by its own referee', () => {
  const ex = findExercise('knee_pushup');
  assert.ok(ex);
  assert.equal(ex.dbId, null);
  assert.equal(canSaveCameraSet(ex), false);
  assert.equal(ex.referee, 'knee_pushup');
  assert.equal(REFEREES.knee_pushup, kneePushup);
  assert.notEqual(kneePushup.support!.strictKnees, true);
  assert.ok(!kneePushup.support!.cheats.includes('knees_down'));
  // The full push-up keeps the strict check; the push-up itself stays saveable.
  assert.equal(pushup.support!.strictKnees, true);
  assert.equal(canSaveCameraSet(findExercise('pushup')!), true);
});
