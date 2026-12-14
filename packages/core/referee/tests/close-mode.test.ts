// Regression tests for the real videos of Dec 2026 (SYNTHETIC landmark sequences, not recordings):
//  - standing, walking in and bending down made phantom rep attempts ("Rep 15 not counted" before any push-up);
//  - with the phone on the floor under the face the model invented hips, knees and ankles, and the cheat checks
//    fired on them ("Hands on a raised surface" on almost every rep);
//  - close to the face nothing was counted at all.
// The body: arm 0.62 m (upper 0.33, fore 0.29), torso 0.5, legs 0.9, shoulders 0.4 wide. A pinhole camera looks at
// it from the side, from the front (on the floor 2 m ahead) or from below (flat on the floor under the face).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHEAT_MESSAGES, CLOSE_REP_TIP, createCloseCounter, createSession, pushup, TOO_CLOSE } from '../index.ts';
import type { Frame, Joint, Landmark, Vec } from '../types.ts';

const FPS = 30, DT = 1000 / FPS, RAD = Math.PI / 180;
const UPPER = 0.33, FORE = 0.29;
const ASPECT = 9 / 16; // portrait phone
/** Body point: forward (toward the head), up, lateral (person's left +). Metres. */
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

/** Push-up body at an elbow angle: wrists on the floor under the shoulders, feet on the floor behind. */
function pushBody(elbowDeg: number): Body {
  const d = Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(elbowDeg * RAD));
  const S = [0, d], W = [0, 0];
  const alpha = Math.acos((FORE ** 2 + d * d - UPPER ** 2) / (2 * FORE * d));
  const dir = Math.PI / 2 + alpha;
  const E = [W[0] + FORE * Math.cos(dir), W[1] + FORE * Math.sin(dir)];
  const ax = S[0] - Math.sqrt(1.4 ** 2 - (S[1] - 0.08) ** 2);
  const A = [ax, 0.08];
  const at = (k: number) => [S[0] + (A[0] - S[0]) * k, S[1] + (A[1] - S[1]) * k];
  const H = at(0.5 / 1.4), K = at(0.95 / 1.4);
  const nose: B = [S[0] + 0.2, S[1] - 0.04, 0];
  const b: Body = { nose, left_eye: [nose[0] - 0.02, nose[1] + 0.03, 0.032], right_eye: [nose[0] - 0.02, nose[1] + 0.03, -0.032] };
  const put = (part: string, p: number[], l: number) => { b[`left_${part}` as Joint] = [p[0], p[1], l]; b[`right_${part}` as Joint] = [p[0], p[1], -l]; };
  put('shoulder', S, 0.2); put('elbow', E, 0.23); put('wrist', W, 0.25);
  put('hip', H, 0.12); put('knee', K, 0.1); put('ankle', A, 0.1); put('heel', [A[0] - 0.02, 0.04], 0.1); put('foot_index', [A[0] + 0.03, 0.01], 0.1);
  return b;
}

/** Standing 2.2 m from a camera on the floor, facing it, elbows bent to `elbowDeg` (adjusting clothes, walking). */
function standBody(elbowDeg: number): Body {
  const S = [0, 1.45];
  const th = (180 - elbowDeg) * RAD; // forearm swings forward (toward the camera) as the elbow bends
  const E = [0, S[1] - UPPER], W = [FORE * Math.sin(th), E[1] - FORE * Math.cos(th)];
  const nose: B = [0.08, 1.65, 0];
  const b: Body = { nose, left_eye: [0.06, 1.68, 0.032], right_eye: [0.06, 1.68, -0.032] };
  const put = (part: string, p: number[], l: number) => { b[`left_${part}` as Joint] = [p[0], p[1], l]; b[`right_${part}` as Joint] = [p[0], p[1], -l]; };
  put('shoulder', S, 0.2); put('elbow', E, 0.22); put('wrist', W, 0.22);
  put('hip', [0, 0.95], 0.12); put('knee', [0.02, 0.5], 0.1); put('ankle', [0, 0.08], 0.1); put('heel', [-0.04, 0.03], 0.1); put('foot_index', [0.12, 0.01], 0.1);
  return b;
}

const lerpBody = (a: Body, b: Body, k: number): Body => {
  const out: Body = {};
  for (const j of Object.keys(a) as Joint[]) out[j] = a[j]!.map((v, i) => v + (b[j]![i] - v) * k) as B;
  return out;
};

type Cam = 'side' | 'front' | 'close';
/**
 * Body -> frame. side: orthographic, camera at the person's left. front: pinhole on the floor 2 m ahead of the head
 * (pushBody places the head at forward 0.2). close: pinhole flat on the floor just ahead of the face, looking up.
 * `vis` = confidence per joint; `noise` = picture wobble.
 */
function shoot(t: number, b: Body, cam: Cam, n: () => number, vis: (j: Joint) => number = () => 0.95, noise = 0.002): Frame {
  const j: Frame['j'] = {}, w: NonNullable<Frame['w']> = {};
  const hips = [b.left_hip!, b.right_hip!];
  const origin = [0, 1, 2].map((i) => (hips[0][i] + hips[1][i]) / 2);
  for (const [name, p] of Object.entries(b) as [Joint, B][]) {
    let x: number, y: number;
    if (cam === 'side') { x = 0.45 + 0.28 * p[0]; y = 0.8 - 0.28 * p[1]; }
    else if (cam === 'front') {
      const depth = 2.2 - p[0];
      x = ASPECT / 2 - (0.8 * p[2]) / depth; y = 0.7 - (0.8 * (p[1] - 0.1)) / depth;
    } else {
      const depth = Math.max(0.05, p[1]); // the camera looks straight up
      x = ASPECT / 2 + (0.7 * p[2]) / depth; y = 0.45 + (0.7 * (0.25 - p[0])) / depth;
    }
    j[name] = [x + noise * n(), y + noise * n(), 0, vis(name)] as Landmark;
    // World landmarks in camera axes, origin between the hips (side and front only; flat-up phone: no 3D trust).
    const r = p.map((v, i) => v - origin[i]);
    if (cam === 'side') w[name] = [r[0], -r[1], -r[2]] as Vec;
    else if (cam === 'front') w[name] = [-r[2], -r[1], -r[0]] as Vec;
  }
  return cam === 'close' ? { t: Math.round(t), j } : { t: Math.round(t), j, w };
}

/** Push-up frames: `hold` s at the top, then reps of `secs`, with a short pause at the top between them. */
function pushups(n: number, cam: Cam, o: { seed?: number; secs?: number; hold?: number; t0?: number; vis?: (j: Joint) => number; bottom?: number } = {}) {
  const r = rng(o.seed ?? 1);
  const out: Frame[] = [];
  let t = o.t0 ?? 0;
  const push = (a: number) => { out.push(shoot(t, pushBody(a), cam, r, o.vis)); t += DT; };
  for (let k = 0; k < (o.hold ?? 1.5) * FPS; k++) push(170);
  for (let i = 0; i < n; i++) {
    const frames = Math.round((o.secs ?? 1.6) * FPS);
    for (let k = 1; k <= frames; k++) push(170 - ((170 - (o.bottom ?? 80)) * (1 - Math.cos((2 * Math.PI * k) / frames))) / 2);
    for (let k = 0; k < 12; k++) push(170);
  }
  return { frames: out, t };
}

function run(frames: Frame[]) {
  const s = createSession(pushup, ASPECT, { anyAngle: true, support: true });
  const lives = frames.map((f) => s.push(f));
  return { reps: s.finish().reps, lives };
}
const show = (reps: { valid: boolean; reason: string | null }[]) => JSON.stringify(reps.map((r) => [r.valid, r.reason]));

test('posture gate: standing, moving the arms, bending down and getting into position make NO rep attempts', () => {
  const r = rng(3);
  const frames: Frame[] = [];
  let t = 0;
  const add = (b: Body) => { frames.push(shoot(t, b, 'front', r)); t += DT; };
  // Standing: six arm bends (fixing clothes, walking in) down to 60° and back.
  for (let i = 0; i < 6; i++) for (let k = 0; k <= 30; k++) add(standBody(170 - (110 * (1 - Math.cos((2 * Math.PI * k) / 30))) / 2));
  // Bending down into position over 1.5 s, the elbows bending on the way.
  for (let k = 0; k <= 45; k++) add(lerpBody(standBody(150), pushBody(110 + 60 * (k / 45)), k / 45));
  const before = run(frames);
  assert.equal(before.reps.length, 0, show(before.reps));
  // ...and while standing there is no red form message ("Hips sagging" on a standing person is nonsense).
  const formTexts = pushup.faults.map((f) => f.message);
  const standing = before.lives.filter((l) => l.inPosition === false);
  assert.ok(standing.length > 0);
  assert.ok(standing.every((l) => !formTexts.includes(l.banner ?? '') && l.level !== 'bad'), JSON.stringify([...new Set(standing.map((l) => l.banner))]));
  // Then 3 push-ups, then standing up again with the arms moving: exactly 3, all counted.
  const set = pushups(3, 'front', { t0: t, hold: 1.5 });
  t = set.t;
  const after: Frame[] = [];
  for (let k = 0; k <= 45; k++) { after.push(shoot(t, lerpBody(pushBody(170), standBody(120), k / 45), 'front', r)); t += DT; }
  for (let i = 0; i < 3; i++) for (let k = 0; k <= 30; k++) { after.push(shoot(t, standBody(170 - (110 * (1 - Math.cos((2 * Math.PI * k) / 30))) / 2), 'front', r)); t += DT; }
  const all = run([...frames, ...set.frames, ...after]);
  assert.equal(all.reps.length, 3, show(all.reps));
  assert.ok(all.reps.every((x) => x.valid), show(all.reps));
});

test('posture gate: not confirmed in position (wrists not seen) -> no red form message, even with the hips low', () => {
  // Like the browser check: a body lying along the picture, hips low, hands out of view. Nothing says it is a
  // push-up position, so "Hips sagging" must not show.
  const r = rng(5);
  const sag = (b: Body): Body => ({ ...b, left_hip: [b.left_hip![0], b.left_hip![1] - 0.14, 0.12], right_hip: [b.right_hip![0], b.right_hip![1] - 0.14, -0.12] });
  const noHands = (j: Joint) => (/_wrist$/.test(j) ? 0 : 0.95);
  const frames: Frame[] = [];
  for (let k = 0; k < 3 * FPS; k++) frames.push(shoot(k * DT, sag(pushBody(170)), 'front', r, noHands));
  const { lives, reps } = run(frames);
  assert.equal(reps.length, 0);
  assert.ok(lives.every((l) => l.inPosition !== true));
  const formTexts = pushup.faults.map((f) => f.message);
  assert.ok(lives.every((l) => !formTexts.includes(l.banner ?? '') && l.level !== 'bad'), JSON.stringify([...new Set(lives.map((l) => l.banner))]));
});

test('posture gate: small wobbles at the top are not rep attempts (no "not counted")', () => {
  const { frames } = pushups(4, 'side', { bottom: 137 }); // dips of 33°: below MIN_RANGE_DEG
  const { reps } = run(frames);
  assert.equal(reps.length, 0, show(reps));
});

for (const cam of ['side', 'front'] as const) {
  test(`10 clean push-ups, ${cam === 'side' ? 'side view' : 'front view at 2 m'}: 10 counted`, () => {
    const { frames } = pushups(10, cam, { seed: cam === 'side' ? 5 : 6 });
    const { reps, lives } = run(frames);
    assert.equal(reps.length, 10, show(reps));
    assert.ok(reps.every((r) => r.valid), show(reps));
    assert.ok(lives.every((l) => l.mode === 'normal'));
  });
}

test('close mode: phone on the floor under the face, 10 push-ups: 10 counted, with the close-mode tip', () => {
  // Hips, knees, ankles out of view, invented by the model at the bottom edge with middling confidence; the wrists
  // invented in the bottom corners.
  const invented = (j: Joint) => (/_(hip|knee|ankle|heel|foot_index|wrist|elbow)$/.test(j) ? 0.6 : 0.95);
  const { frames } = pushups(10, 'close', { vis: invented, hold: 2 });
  for (const f of frames) {
    for (const k of ['left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'] as const) f.j[k] = [0.25 + (k.startsWith('left') ? 0.1 : -0.1), 0.99, 0, 0.6];
    f.j.left_wrist = [0.01, 0.97, 0, 0.6]; f.j.right_wrist = [ASPECT - 0.01, 0.97, 0, 0.6];
  }
  const { reps, lives } = run(frames);
  assert.ok(lives.some((l) => l.mode === 'close'), 'switched to close mode');
  assert.equal(reps.length, 10, show(reps));
  assert.ok(reps.every((r) => r.valid && r.reason === CLOSE_REP_TIP), show(reps));
  // Invented points never drive a cheat tip or a banner.
  const cheatTexts = Object.values(CHEAT_MESSAGES).flatMap((m) => [m.weak, m.strong]);
  assert.ok(lives.every((l) => !cheatTexts.includes(l.tip ?? '') && !cheatTexts.includes(l.banner ?? '')));
});

test('close mode on a slow phone (5 frames a second): baseline in time, no "move back" message, reps counted', () => {
  const { frames } = pushups(6, 'close', { hold: 3, secs: 2.4 });
  const slow = frames.filter((_, i) => i % 6 === 0); // 30 fps -> 5 fps
  const { reps, lives } = run(slow);
  assert.ok(lives.some((l) => l.mode === 'close'), 'switched to close mode');
  assert.ok(lives.every((l) => l.banner !== TOO_CLOSE), 'never told to move back');
  assert.equal(reps.filter((r) => r.valid).length, 6, show(reps));
});

test('too close: no steady top position for the baseline -> ONE instruction to move the phone back', () => {
  const r = rng(9);
  const frames: Frame[] = [];
  // The face keeps bobbing near the lens (never steady) for 6 s.
  for (let k = 0; k < 6 * FPS; k++) frames.push(shoot(k * DT, pushBody(120 + 50 * Math.sin(k / 3)), 'close', r));
  const { lives, reps } = run(frames);
  assert.equal(lives[lives.length - 1].banner, TOO_CLOSE);
  assert.equal(reps.length, 0);
});

test('invented legs never reach the rules: side view, legs at the frame edge or unsure, every rep counts with no cheat tip', () => {
  const { frames } = pushups(5, 'side', { seed: 12, vis: (j) => (/_(knee|ankle|heel|foot_index)$/.test(j) ? 0.55 : 0.95) });
  for (const f of frames) {
    // The model's guesses: ankles drawn high (would read as hands on a raised surface), knees at the hands' level.
    f.j.left_ankle = [0.3, 0.2, 0, 0.55]; f.j.right_ankle = [0.3, 0.2, 0, 0.55];
    f.j.left_knee = [0.5, 0.8, 0, 0.6]; f.j.right_knee = [0.5, 0.8, 0, 0.6];
    f.j.left_heel = [0.0, 0.5, 0, 0.9]; f.j.left_foot_index = [0.01, 0.99, 0, 0.9]; // confident, but at the edge
    if (f.w) for (const k of ['left_ankle', 'right_ankle', 'left_knee', 'right_knee'] as const) f.w[k] = [0, -0.6, 0];
  }
  const { reps, lives } = run(frames);
  assert.equal(reps.length, 5, show(reps));
  assert.ok(reps.every((r) => r.valid), show(reps));
  const cheatTexts = Object.values(CHEAT_MESSAGES).flatMap((m) => [m.weak, m.strong]);
  assert.ok(reps.every((r) => !cheatTexts.includes(r.reason ?? '')), show(reps));
  assert.ok(lives.every((l) => !cheatTexts.includes(l.tip ?? '')));
});

// Close counter on its own, with sizes like a real recording (headless browser, ~5 frames a second): the eye
// distance jitters ~10% at the top, and at the bottom of a rep the shoulders leave the frame.
function faceFrame(t: number, eye: number, sh: number | null, noseY: number): Frame {
  const cx = 0.66, y = 0.4;
  const j: Frame['j'] = {
    nose: [cx, noseY, 0, 0.99],
    left_eye: [cx + eye / 2, y - 0.05, 0, 0.99], right_eye: [cx - eye / 2, y - 0.05, 0, 0.99],
  };
  if (sh !== null) { j.left_shoulder = [cx + sh / 2, 0.85, 0, 0.99]; j.right_shoulder = [cx - sh / 2, 0.85, 0, 0.99]; }
  return { t, j };
}

test('close counter: noisy eye distance at the top still gets a baseline, so reps count when the shoulders leave the frame', () => {
  const c = createCloseCounter();
  let t = 0, reps = 0;
  const step = (eye: number, sh: number | null, nose: number) => { if (c.push(faceFrame(t, eye, sh, nose))) reps++; t += 200; };
  for (let k = 0; k < 12; k++) step(0.137 + (k % 2 ? 0.006 : -0.006), 0.59, 0.39); // eye spread ~9%: steady enough with shoulders
  assert.ok(c.hasBaseline);
  for (let i = 0; i < 4; i++) {
    step(0.18, 0.66, 0.33); step(0.23, null, 0.28); step(0.25, null, 0.26); step(0.22, null, 0.29); // down: shoulders out
    step(0.16, 0.62, 0.36); step(0.138, 0.59, 0.39); step(0.137, 0.59, 0.39);
  }
  assert.equal(reps, 4);
});

test('close counter: a one-frame tracking glitch (face suddenly tiny) is skipped: no rep counted twice', () => {
  const c = createCloseCounter();
  let t = 0;
  const reps: unknown[] = [];
  const step = (eye: number, sh: number | null, nose: number) => { const r = c.push(faceFrame(t, eye, sh, nose)); if (r) reps.push(r); t += 200; };
  for (let k = 0; k < 12; k++) step(0.137, 0.59, 0.39);
  for (let i = 0; i < 3; i++) {
    // A glitch at the bottom must not end the rep early (that would count one push-up twice).
    step(0.2, 0.7, 0.31); step(0.25, null, 0.26); step(0.03, 0.09, 0.39); step(0.25, null, 0.26); step(0.21, 0.7, 0.3); step(0.16, 0.62, 0.36); step(0.137, 0.59, 0.39); step(0.137, 0.59, 0.39);
  }
  assert.equal(reps.length, 3);
  assert.ok(c.ratio !== null && c.ratio > 0.9);
});

test('one physical push-up = one attempt: down, half up, down again, then up counts once (never an extra "not counted")', () => {
  const r = rng(11);
  const frames: Frame[] = [];
  let t = 0;
  const add = (a: number) => { frames.push(shoot(t, pushBody(a), 'side', r)); t += DT; };
  const go = (from: number, to: number, secs: number) => { const n = Math.round(secs * FPS); for (let k = 1; k <= n; k++) add(from + ((to - from) * (1 - Math.cos((Math.PI * k) / n))) / 2); };
  for (let k = 0; k < 1.5 * FPS; k++) add(170);
  for (let i = 0; i < 3; i++) { go(170, 80, 0.7); go(80, 130, 0.5); go(130, 85, 0.5); go(85, 170, 0.7); for (let k = 0; k < 12; k++) add(170); }
  const { reps } = run(frames);
  assert.equal(reps.length, 3, show(reps));
  assert.ok(reps.every((x) => x.valid), show(reps));
});
