// Regression tests for real video 3 (Dec 2026), SYNTHETIC landmark sequences (not a recording):
// portrait phone ~1 m in front of the user, low, facing him; shoulders, arms and head seen; hips, knees and ankles
// not. The app showed 4 counted and 13 not counted for 8 push-ups ("Body out of frame" with the wrists at the bottom
// edge, "Tracking jumped" on a blurred frame, "Not deep enough" from the front elbow angle, "Too fast", "Hips
// sagging" from the invented hip), and the stick figure drew a torso on the belly.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHEAT_MESSAGES, createCloseCounter, createIntegrity, createSession, drawableFrame, genuineFrame, plausibleHips, INTEGRITY_REASONS, lowerBodySeen, LEGS_UNVERIFIED_TIP, pushup, kneePushup, KNEE_PUSHUP_STRICT, summarize, UNVERIFIED_VIEW, UPPER_TIP,
} from '../index.ts';
import type { Frame, Joint, Landmark } from '../types.ts';

const FPS = 30, DT = 1000 / FPS, RAD = Math.PI / 180;
const UPPER = 0.33, FORE = 0.29;
const ASPECT = 9 / 16; // portrait phone
type B = [number, number, number]; // forward (toward the head), up, lateral. Metres.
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

/** Upper body in a push-up at an elbow angle: wrists on the floor under the shoulders. */
function pushBody(elbowDeg: number): Body {
  const d = Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(elbowDeg * RAD)); // shoulder height
  const alpha = Math.acos((FORE ** 2 + d * d - UPPER ** 2) / (2 * FORE * d));
  const dir = Math.PI / 2 + alpha;
  const E = [FORE * Math.cos(dir), FORE * Math.sin(dir)];
  const nose: B = [0.2, d - 0.04, 0];
  const b: Body = { nose, left_eye: [0.18, d - 0.01, 0.032], right_eye: [0.18, d - 0.01, -0.032] };
  const put = (part: string, p: number[], l: number) => { b[`left_${part}` as Joint] = [p[0], p[1], l]; b[`right_${part}` as Joint] = [p[0], p[1], -l]; };
  put('shoulder', [0, d], 0.2); put('elbow', E, 0.23); put('wrist', [0, 0], 0.25);
  return b;
}

/**
 * Phone on the floor 1.2 m ahead of the shoulders, 5 cm up, tilted up 30°, portrait (vertical FOV ~65°).
 * Like the real video: the wrists land at the bottom edge, the hips are INVENTED on the belly with good confidence,
 * the knees and ankles are placed outside the picture with low confidence.
 */
function shoot(t: number, b: Body, n: () => number, noise = 0.002): Frame {
  const camX = 1.2, camH = 0.05, tilt = 30 * RAD, f = 0.5 / Math.tan(32.5 * RAD);
  const j: Frame['j'] = {};
  for (const [k, p] of Object.entries(b) as [Joint, B][]) {
    const d = camX - p[0], h = p[1] - camH;
    const zc = d * Math.cos(tilt) + h * Math.sin(tilt), yc = h * Math.cos(tilt) - d * Math.sin(tilt);
    j[k] = [ASPECT / 2 + (f * p[2]) / zc + noise * n(), 0.5 - (f * yc) / zc + noise * n(), 0, 0.95] as Landmark;
  }
  // Wrists at the bottom edge (partly cut off).
  j.left_wrist = [j.left_wrist![0], 0.985, 0, 0.9]; j.right_wrist = [j.right_wrist![0], 0.985, 0, 0.9];
  // Invented lower body: hips on the belly (confident!), knees and ankles below the picture.
  const sh = j.left_shoulder!, sr = j.right_shoulder!;
  const midY = (sh[1] + sr[1]) / 2;
  j.left_hip = [sh[0] - 0.03, midY + 0.12 + noise * n(), 0, 0.8]; j.right_hip = [sr[0] + 0.03, midY + 0.12 + noise * n(), 0, 0.8];
  j.left_knee = [sh[0], 1.15, 0, 0.3]; j.right_knee = [sr[0], 1.15, 0, 0.3];
  j.left_ankle = [sh[0], 1.35, 0, 0.2]; j.right_ankle = [sr[0], 1.35, 0, 0.2];
  return { t: Math.round(t), j };
}

/** `hold` s at the top, then `n` push-ups of `secs` with a short pause at the top between them. */
function pushups(n: number, o: { seed?: number; secs?: number; hold?: number; bottom?: number; blurAt?: number[] } = {}) {
  const r = rng(o.seed ?? 1);
  const out: Frame[] = [];
  let t = 0;
  const push = (a: number) => { out.push(shoot(t, pushBody(a), r)); t += DT; };
  for (let k = 0; k < (o.hold ?? 2) * FPS; k++) push(170);
  for (let i = 0; i < n; i++) {
    const frames = Math.round((o.secs ?? 1.6) * FPS);
    for (let k = 1; k <= frames; k++) push(170 - ((170 - (o.bottom ?? 80)) * (1 - Math.cos((2 * Math.PI * k) / frames))) / 2);
    for (let k = 0; k < 12; k++) push(170);
  }
  // A single blurred frame: the head and shoulders land far from where they are, the next frame is fine again.
  for (const i of o.blurAt ?? []) {
    const f = out[i];
    for (const k of ['nose', 'left_eye', 'right_eye', 'left_shoulder', 'right_shoulder'] as const) {
      const l = f.j[k]!;
      f.j[k] = [l[0] + 0.12, l[1] - 0.2, 0, 0.6];
    }
  }
  return out;
}

function run(frames: Frame[]) {
  const s = createSession(pushup, ASPECT, { anyAngle: true, support: true });
  const lives = frames.map((f) => s.push(f));
  return { reps: s.finish().reps, lives };
}
const show = (reps: { valid: boolean; reason: string | null }[]) => JSON.stringify(reps.map((r) => [r.valid, r.reason]));
const FORM = pushup.faults.map((f) => f.message);
const CHEATS = Object.values(CHEAT_MESSAGES).flatMap((m) => [m.weak, m.strong]);

test('upper-body view: the scene really looks like the video (wrists at the edge, hips invented, legs outside)', () => {
  const f = pushups(0)[0];
  assert.ok(f.j.left_wrist![1] > 0.96 && f.j.left_hip![3] >= 0.7 && f.j.left_ankle![1] > 1);
  assert.equal(lowerBodySeen(f, ASPECT), false);
});

test('upper-body view: 8 push-ups count 8, at most 1 not counted, badge and depth tip, no hip / out-of-frame / cheat message', () => {
  const { reps, lives } = run(pushups(8));
  assert.ok(lives.some((l) => l.mode === 'upper'), 'switched to the upper-body view');
  assert.ok(lives.every((l) => l.mode !== 'close'), 'not mistaken for close mode');
  // Full push-up: the tip says the legs (knee push-ups) can't be checked from here (rep tips still say depth is estimated).
  assert.ok(lives.filter((l) => l.mode === 'upper').every((l) => l.tip === LEGS_UNVERIFIED_TIP));
  assert.equal(reps.filter((r) => r.valid).length, 8, show(reps));
  assert.ok(reps.filter((r) => !r.valid).length <= 1, show(reps));
  const banners = new Set(lives.map((l) => l.banner));
  for (const bad of [INTEGRITY_REASONS.out_of_frame, INTEGRITY_REASONS.pose_jump, ...FORM, ...CHEATS]) assert.ok(!banners.has(bad), `showed: ${bad}`);
});

test('upper-body view, full push-up: the set is labelled "Unverified view: legs not visible", knees are never flagged', () => {
  const s = createSession(pushup, ASPECT, { anyAngle: true, support: true });
  const lives = pushups(8).map((f) => s.push(f));
  const result = s.finish();
  assert.equal(result.unverified, UNVERIFIED_VIEW);
  assert.equal(summarize(result).unverified, UNVERIFIED_VIEW);
  // No knee verdict from here: invented legs never void a rep or show a knee message.
  const knee = [KNEE_PUSHUP_STRICT, ...Object.values(CHEAT_MESSAGES.knees_down)];
  assert.ok(result.reps.every((r) => !knee.includes(r.reason ?? '')), show(result.reps));
  assert.ok(lives.every((l) => !knee.includes(l.banner ?? '') && !knee.includes(l.tip ?? '')));
  // Weak knee cues are logged once per rep counted in this view (never judged).
  const cues = result.cues ?? [];
  assert.equal(cues.length, result.reps.length);
  assert.ok(cues.every((c, i) => c.rep === i + 1 && c.view === 'upper' && c.shoulderGrowth !== null && c.noseShoulderTop !== null), JSON.stringify(cues[0]));
});

test('upper-body view, knee push-up exercise: counted as practice, no "unverified" label (knees down is the exercise)', () => {
  const s = createSession(kneePushup, ASPECT, { anyAngle: true, support: true });
  const lives = pushups(8).map((f) => s.push(f));
  const result = s.finish();
  assert.equal(result.reps.filter((r) => r.valid).length, 8, show(result.reps));
  assert.equal(result.unverified, null);
  assert.ok(lives.filter((l) => l.mode === 'upper').every((l) => l.tip === UPPER_TIP));
});

test('upper-body view: different speeds and seeds (1.1 s to 2.4 s per rep) count every rep once', () => {
  for (const [seed, secs] of [[2, 1.1], [3, 1.4], [4, 2.4]] as const) {
    const { reps } = run(pushups(8, { seed, secs }));
    assert.equal(reps.length, 8, `seed ${seed}: ${show(reps)}`);
    assert.ok(reps.every((r) => r.valid), `seed ${seed}: ${show(reps)}`);
  }
});

test('upper-body view: a single blurred frame (mid-rep or at the top) causes no "tracking jumped" and no extra attempt', () => {
  const frames = pushups(8, { blurAt: [60 + 20, 60 + 70, 60 + 150, 60 + 330] });
  const { reps, lives } = run(frames);
  assert.ok(lives.every((l) => l.banner !== INTEGRITY_REASONS.pose_jump));
  assert.equal(reps.length, 8, show(reps));
  assert.ok(reps.every((r) => r.valid), show(reps));
});

test('upper-body view: shallow dips (elbows to 140°) are not attempts; half-depth reps count with the depth tip', () => {
  const shallow = run(pushups(5, { bottom: 145 }));
  assert.equal(shallow.reps.length, 0, show(shallow.reps));
  const half = run(pushups(5, { bottom: 115 }));
  assert.equal(half.reps.length, 5, show(half.reps));
  assert.ok(half.reps.every((r) => r.valid && /depth is estimated/.test(r.reason ?? '')), show(half.reps));
});

test('integrity: one blurred frame is not a jump with jumpFrames 3; a sustained jump still is', () => {
  const ex = { ...pushup, joints: ['left_shoulder', 'right_shoulder'] as Joint[] }; // + nose (always watched)
  const at = (t: number, dy: number): Frame => ({ t, j: { nose: [0.28, 0.3 + dy, 0, 0.9], left_shoulder: [0.38, 0.45 + dy, 0, 0.9], right_shoulder: [0.18, 0.45 + dy, 0, 0.9] } });
  const integ = createIntegrity(ex, ASPECT, { jumpFrames: 3 });
  const glitch = [0, 0, 0, 0.25, 0, 0, 0].map((dy, i) => integ.push(at(i * 33, dy)));
  assert.ok(glitch.every((e) => e === null));
  const sustained = [0, 0, 0.25, 0.25, 0.25, 0.25].map((dy, i) => integ.push(at(1000 + i * 33, dy)));
  assert.ok(sustained.includes('pose_jump'));
  // The normal rules are unchanged: one frame is enough there.
  const normal = createIntegrity(ex, ASPECT);
  assert.ok([0, 0, 0.25, 0].map((dy, i) => normal.push(at(i * 33, dy))).includes('pose_jump'));
});

test('lower body: legs crumpled onto the torso (as the real model did in the browser check) are not "seen"', () => {
  // Numbers from the saved landmarks of the browser check: hips confident, knees and ankles inside the picture
  // but on the belly.
  const f: Frame = { t: 0, j: {
    left_shoulder: [0.68, 0.38, 0, 0.99], right_shoulder: [0.42, 0.38, 0, 0.99],
    left_hip: [0.6, 0.67, 0, 1], right_hip: [0.5, 0.67, 0, 1],
    left_knee: [0.62, 0.7, 0, 0.4], right_knee: [0.52, 0.71, 0, 0.4], left_ankle: [0.55, 0.83, 0, 0.3], right_ankle: [0.5, 0.84, 0, 0.3],
  } };
  assert.equal(lowerBodySeen(f, 4 / 3), false);
  // A real leg (knee well below the hip) is seen, even with low confidence (loose trousers).
  const real: Frame = { t: 0, j: { ...f.j, left_knee: [0.62, 0.86, 0, 0.3] } };
  assert.equal(lowerBodySeen(real, 4 / 3), true);
});

test('integrity: the watched side switching (left shoulder <-> right shoulder) is not a jump', () => {
  const ex = { ...pushup, joints: ['left_shoulder', 'right_shoulder'] as Joint[] };
  const integ = createIntegrity(ex, ASPECT);
  // Same pose every frame; only which shoulder looks more visible flips (as in the browser check).
  const events = Array.from({ length: 12 }, (_, i) => {
    const hi = i % 4 < 2 ? 0.95 : 0.7;
    return integ.push({ t: i * 33, j: { nose: [0.28, 0.3, 0, 0.9], left_shoulder: [0.4, 0.45, 0, hi], right_shoulder: [0.16, 0.45, 0, 1.65 - hi] } });
  });
  assert.ok(events.every((e) => e === null), JSON.stringify(events));
});

test('stick figure: never draws invented joints; upper-body figure when the lower body is not in the picture', () => {
  for (const f of pushups(2)) {
    const d = drawableFrame(f, ASPECT);
    for (const k of Object.keys(d.j)) assert.ok(!/_(hip|knee|ankle|heel|foot_index)$/.test(k), `drew ${k}`);
    assert.ok(!d.j.left_wrist && !d.j.right_wrist, 'wrists cut by the bottom edge are not drawn');
    assert.ok(d.j.left_shoulder && d.j.nose);
  }
  // Whole body genuinely seen: hips and legs are drawn, an unsure knee is not.
  const full: Frame = { t: 0, j: {
    left_shoulder: [0.3, 0.3, 0, 0.95], left_hip: [0.3, 0.55, 0, 0.9], left_knee: [0.3, 0.72, 0, 0.5], left_ankle: [0.3, 0.9, 0, 0.9],
  } };
  const d = drawableFrame(full, ASPECT);
  assert.ok(d.j.left_hip && d.j.left_ankle && !d.j.left_knee);
  // Once the session counts in the upper-body view, one frame with plausible-looking legs does not bring a torso back.
  const held = drawableFrame(full, ASPECT, true);
  assert.ok(held.j.left_shoulder && !held.j.left_hip && !held.j.left_ankle);
});

test('stick figure: confident hips on the belly (phone close, Dec 2026 video) are not drawn, nor the legs from them', () => {
  const j = (x: number, y: number): Landmark => [x, y, 0, 0.95];
  // Upper arm 0.12 long; "hips" 0.07 under the shoulders: on the belly.
  const belly: Frame = { t: 0, j: {
    left_shoulder: j(0.4, 0.3), right_shoulder: j(0.2, 0.3), left_elbow: j(0.45, 0.18), right_elbow: j(0.15, 0.18),
    left_hip: j(0.38, 0.37), right_hip: j(0.22, 0.37), left_knee: j(0.38, 0.6), left_ankle: j(0.38, 0.85),
  } };
  const d = plausibleHips(belly);
  assert.ok(!d.j.left_hip && !d.j.right_hip && !d.j.left_knee && !d.j.left_ankle, JSON.stringify(Object.keys(d.j)));
  assert.ok(d.j.left_shoulder && d.j.left_elbow);
  // A real torso (0.25 long, about two upper arms) stays.
  const real: Frame = { t: 0, j: { ...belly.j, left_hip: j(0.37, 0.55), right_hip: j(0.23, 0.55) } };
  assert.ok(plausibleHips(real).j.left_hip && plausibleHips(real).j.left_knee);
  // No elbow seen: shoulder width is the measure.
  const noElbows: Frame = { t: 0, j: { left_shoulder: j(0.4, 0.3), right_shoulder: j(0.2, 0.3), left_hip: j(0.38, 0.38) } };
  assert.ok(!plausibleHips(noElbows).j.left_hip);
});

test('upper-body view: the baseline taken mid-movement (view switched on low down) moves up to the real top', () => {
  const r = rng(9);
  const frames: Frame[] = [];
  let t = 0;
  // Holding still low down (elbows 100°) when the view switches on, then 6 push-ups from the top to 95°: without
  // moving the baseline up they would barely pass it.
  for (let k = 0; k < 2 * FPS; k++) { frames.push(shoot(t, pushBody(100), r)); t += DT; }
  for (let k = 1; k <= 20; k++) { frames.push(shoot(t, pushBody(100 + (70 * k) / 20), r)); t += DT; }
  for (let i = 0; i < 6; i++) {
    for (let k = 1; k <= 48; k++) { frames.push(shoot(t, pushBody(170 - (75 * (1 - Math.cos((2 * Math.PI * k) / 48))) / 2), r)); t += DT; }
    for (let k = 0; k < 12; k++) { frames.push(shoot(t, pushBody(170), r)); t += DT; }
  }
  const { reps } = run(frames);
  assert.equal(reps.length, 6, show(reps));
  assert.ok(reps.every((x) => x.valid), show(reps));
});

test('upper-body counter: a 3-frame blur at the top (too short to be a push-up) is not an attempt', () => {
  const c = createCloseCounter(() => 'upper');
  const r = rng(7);
  const reps: unknown[] = [];
  for (let k = 0; k < 120; k++) {
    const f = shoot(k * DT, pushBody(170), r);
    if (k >= 70 && k < 73) for (const j of ['nose', 'left_eye', 'right_eye', 'left_shoulder', 'right_shoulder'] as const) { const l = f.j[j]!; f.j[j] = [l[0], l[1] + 0.15, 0, l[3]]; }
    const rep = c.push(genuineFrame(f, ASPECT));
    if (rep) reps.push(rep);
  }
  assert.ok(c.hasBaseline);
  assert.equal(reps.length, 0, JSON.stringify(reps));
});
