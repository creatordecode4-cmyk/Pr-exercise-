// Loose clothes and support cheats (packages/core/referee/support). SYNTHETIC landmark sequences, not recordings.
// A stick body with adult proportions (metres): arm 0.62, torso 0.5, thigh 0.45, shin 0.45, seen from the side
// (or the front for squats), mapped into a picture with y down. "Loose trousers" = leg points with middling
// confidence (0.55) that wobble a lot; "hidden" = leg points below the detector's 0.5 limit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, TOO_FAST, NOT_STANDING, SQUAT_PARTIAL_TIP, SQUAT_TOO_SHALLOW, CHEAT_MESSAGES, KNEE_PUSHUP_STRICT, KNEES_HIDDEN_MESSAGES, LEGS_HIDDEN_TIP, plank, pushup, squat, inclinePushup, wallPushup, pikePushup, diamondPushup, REFEREES, grade, createLatch } from '../index.ts';
import type { Exercise, Frame, Joint, RepEvent } from '../types.ts';
import { SUPPORT } from '../support/config.ts';
import type { TestContext } from 'node:test';

/** The cheat checks are tips only by default (config ENFORCE: false). These tests turn enforcement on for one test. */
function enforceIn(t: TestContext) {
  const s = SUPPORT as { ENFORCE: boolean };
  s.ENFORCE = true;
  t.after(() => { s.ENFORCE = false; });
}

const FPS = 30, DT = 1000 / FPS, RAD = Math.PI / 180;
const UPPER = 0.33, FORE = 0.29, TORSO = 0.5, THIGH = 0.45, SHIN = 0.45;
type P = [number, number]; // metres: x forward (toward the head), y UP from the floor
type Body = Partial<Record<Joint, P>>;
const LEG_JOINTS = new Set(['knee', 'ankle', 'heel', 'foot_index']);
const isLeg = (j: string) => LEG_JOINTS.has(j.replace(/^(left|right)_/, ''));

/** Seeded noise (mulberry32 + Box-Muller): same numbers every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  const r = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
}

type Legs = 'seen' | 'loose' | 'hidden';
type Cam = { legs?: Legs; seed?: number; front?: boolean; floor?: number };

/** Body (metres) -> frame (picture units, y down). Both sides at the same picture point for a side view. */
function toFrame(t: number, body: Body, cam: Cam, n: () => number): Frame {
  const legs = cam.legs ?? 'seen';
  const j: Frame['j'] = {};
  const floor = cam.floor ?? 0.8;
  for (const [name, [x, y]] of Object.entries(body) as [Joint, P][]) {
    const leg = isLeg(name);
    const vis = leg ? (legs === 'seen' ? 0.95 : legs === 'loose' ? 0.55 : 0.2) : 0.95;
    const wobble = leg && legs !== 'seen' ? 0.04 : 0.002; // loose cloth: leg points jump around
    j[name] = [0.8 + 0.36 * x + wobble * n(), floor - 0.36 * y + wobble * n(), 0, vis];
  }
  return { t: Math.round(t), j };
}

/** Both sides of a side-view body from one side's points (the far side a little behind: same picture point). */
function bothSides(one: Record<string, P>): Body {
  const out: Body = {};
  for (const [k, v] of Object.entries(one)) {
    if (k === 'nose') out.nose = v;
    else { out[`left_${k}` as Joint] = v; out[`right_${k}` as Joint] = v; }
  }
  return out;
}

const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const along = (a: P, b: P, k: number): P => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

// ---------- push-ups ----------

type PushOpts = { knees?: boolean; sag?: number; hands?: number; thigh?: boolean; shift?: number };

/** Side view, head to the right. `hands`: height of the hands (m, a raised surface). */
function pushBody(elbowDeg: number, o: PushOpts = {}): Body {
  const h = o.hands ?? 0;
  const d = Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(elbowDeg * RAD));
  const sx = o.shift ?? 0;
  const W: P = [0, h], S: P = [sx, h + Math.sqrt(d * d - sx * sx)];
  const alpha = Math.acos((FORE ** 2 + d * d - UPPER ** 2) / (2 * FORE * d));
  const dir = Math.atan2(S[1] - W[1], S[0] - W[0]) + alpha; // forearm turns back toward the feet
  const E: P = [W[0] + FORE * Math.cos(dir), W[1] + FORE * Math.sin(dir)];
  let H: P, K: P, A: P;
  if (o.knees) {
    const kx = S[0] - Math.sqrt(0.95 ** 2 - (S[1] - 0.05) ** 2);
    K = [kx, 0.05]; H = along(S, K, TORSO / 0.95); A = add(K, [-0.4, 0.02]); // shins flat on the floor
  } else {
    const ax = S[0] - Math.sqrt(1.4 ** 2 - (S[1] - 0.08) ** 2);
    A = [ax, 0.08]; H = along(S, A, TORSO / 1.4); K = along(S, A, 0.95 / 1.4);
  }
  const sag = o.sag ?? 0;
  H = [H[0], H[1] - sag]; K = [K[0], K[1] - sag / 2];
  const body = bothSides({ shoulder: S, elbow: E, wrist: W, hip: H, knee: K, ankle: A, heel: add(A, [0.02, 0.04]), foot_index: add(A, [-0.03, -0.06]), nose: add(S, [0.2, -0.04]) } as Record<string, P>);
  if (o.thigh) { body.right_wrist = add(H, [0.06, 0]); body.right_elbow = along(S, H, 0.5); }
  return body;
}

/** `bottoms`: lowest elbow angle per rep. A rep takes `secs`; `bounce` = a sharp V with no pause at the bottom. */
function pushSet(bottoms: number[], o: PushOpts & Cam & { secs?: number; bounce?: boolean; per?: (i: number) => PushOpts } = {}): Frame[] {
  const n = rng(o.seed ?? 1);
  const out: Frame[] = [];
  let t = 0;
  const push = (a: number, i: number) => { out.push(toFrame(t, pushBody(a, { ...o, ...o.per?.(i) }), o, n)); t += DT; };
  for (let k = 0; k < 45; k++) push(170, 0);
  bottoms.forEach((b, i) => {
    const frames = Math.round((o.secs ?? 1.6) * FPS);
    for (let k = 1; k <= frames; k++) {
      const u = k / frames;
      push(o.bounce ? 170 - (170 - b) * (1 - Math.abs(2 * u - 1)) : 170 - ((170 - b) * (1 - Math.cos(2 * Math.PI * u))) / 2, i);
    }
    for (let k = 0; k < 24; k++) push(170, i);
  });
  return out;
}

function run(ex: Exercise, frames: Frame[], support = true) {
  const s = createSession(ex, 16 / 9, { support, anyAngle: true });
  const lives = frames.map((f) => s.push(f));
  return { reps: s.finish().reps, lives, last: lives[lives.length - 1] };
}
const reasons = (reps: RepEvent[]) => JSON.stringify(reps.map((r) => [r.valid, r.reason]));

test('support: the synthetic push-up body has the elbow angle it was built with', () => {
  for (const e of [170, 120, 80]) {
    const b = pushBody(e);
    const [s, el, w] = [b.left_shoulder!, b.left_elbow!, b.left_wrist!];
    const u = [s[0] - el[0], s[1] - el[1]], v = [w[0] - el[0], w[1] - el[1]];
    const a = Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]))) / RAD;
    assert.ok(Math.abs(a - e) < 0.01, `${a} vs ${e}`);
  }
});

for (const legs of ['seen', 'loose', 'hidden'] as const) {
  test(`support, push-up, legs ${legs}: clean reps count`, () => {
    const { reps, lives } = run(pushup, pushSet([80, 80, 80], { legs, seed: 3 }));
    assert.equal(reps.length, 3);
    assert.ok(reps.every((r) => r.valid), reasons(reps));
    if (legs !== 'seen') assert.ok(lives.some((l) => l.tip === LEGS_HIDDEN_TIP), 'calm clothing tip shown');
    else assert.ok(lives.every((l) => l.tip === null));
    // The tip is never an error: it never colours the screen red on its own.
    assert.ok(lives.every((l) => l.level !== 'bad'), 'never "bad" on a clean set');
  });
}

test('support, push-up: loose trousers do NOT reject reps (the old path, without support, would judge the wobbly legs)', () => {
  const frames = pushSet([80, 80, 80, 80], { legs: 'loose', seed: 9 });
  const withSupport = run(pushup, frames).reps;
  assert.ok(withSupport.every((r) => r.valid), reasons(withSupport));
});

for (const legs of ['seen', 'hidden'] as const) {
  test(`support, push-up, legs ${legs}: a knee push-up is not counted as a full push-up [ENFORCE on]`, (t) => {
    enforceIn(t);
    const { reps } = run(pushup, pushSet([80, 80], { legs, knees: true }));
    assert.equal(reps.length, 2);
    for (const r of reps) {
      assert.equal(r.valid, false);
      // Knees seen: the strict check wins (with or without ENFORCE). Knees hidden: shoulders and hips alone can't
      // tell a knee push-up from badly sagging hips, and it says so.
      assert.equal(r.reason, legs === 'seen' ? KNEE_PUSHUP_STRICT : KNEES_HIDDEN_MESSAGES.reps);
      assert.match(r.reason!, /^Knee push-up detected/);
    }
  });
}

test('support, push-up, legs hidden: sagging hips are still caught (hip vs the inferred leg line) [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps } = run(pushup, pushSet([80, 80], { legs: 'hidden', sag: 0.14 }));
  assert.equal(reps.length, 2);
  assert.ok(reps.every((r) => !r.valid && /sagging/i.test(r.reason ?? '')), reasons(reps));
});

test('support, push-up, legs hidden: a mild sag is counted (inferred evidence counts for less)', () => {
  const { reps } = run(pushup, pushSet([80, 80], { legs: 'hidden', sag: 0.07 }));
  assert.ok(reps.every((r) => r.valid), reasons(reps));
});

test('support, push-up: hands on a raised surface are caught [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps } = run(pushup, pushSet([80, 80], { hands: 0.45 }));
  assert.ok(reps.length >= 1);
  assert.ok(reps.every((r) => !r.valid && r.reason === CHEAT_MESSAGES.hands_raised.strong), reasons(reps));
});

test('support, incline push-up: hands on the bench are the exercise, not a cheat', () => {
  const { reps } = run(inclinePushup, pushSet([80, 80], { hands: 0.45, legs: 'hidden' }));
  assert.ok(reps.length >= 1);
  assert.ok(reps.every((r) => r.reason !== CHEAT_MESSAGES.hands_raised.strong && r.reason !== CHEAT_MESSAGES.knees_down.strong), reasons(reps));
});

test('support, push-up: a hand on the thigh is caught [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps, lives } = run(pushup, pushSet([80, 80], { thigh: true }));
  assert.ok(reps.length >= 1);
  assert.ok(reps.every((r) => !r.valid && r.reason === CHEAT_MESSAGES.hand_on_thigh.strong), reasons(reps));
  assert.ok(lives.some((l) => l.banner === CHEAT_MESSAGES.hand_on_thigh.strong && l.level === 'bad'));
});

test('support, push-up: rocking the body over the hands is caught [ENFORCE on]', (t) => {
    enforceIn(t);
  // Shift the shoulders forward and back by up to 0.45 m during each rep (rocking).
  const n = rng(4);
  let time = 0;
  const out: Frame[] = [];
  const push = (a: number, shift: number) => { out.push(toFrame(time, pushBody(a, { shift }), {}, n)); time += DT; };
  for (let k = 0; k < 45; k++) push(170, 0);
  for (let r = 0; r < 2; r++) {
    for (let k = 1; k <= 48; k++) {
      const u = k / 48;
      push(170 - (90 * (1 - Math.cos(2 * Math.PI * u))) / 2, 0.45 * Math.sin(2 * Math.PI * u));
    }
    for (let k = 0; k < 24; k++) push(170, 0);
  }
  const { reps } = run(pushup, out);
  assert.equal(reps.length, 2);
  assert.ok(reps.every((r) => !r.valid && r.reason === CHEAT_MESSAGES.body_shift.strong), reasons(reps));
});

test('support, push-up: bouncing out of the bottom gets at least a tip; a controlled rep does not', () => {
  // 0.55 s: a bounce that still counts, with the bounce tip.
  const bounced = run(pushup, pushSet([80], { bounce: true, secs: 0.55 })).reps;
  assert.equal(bounced.length, 1);
  assert.ok(bounced.every((r) => r.reason === CHEAT_MESSAGES.bounce.weak || r.reason === CHEAT_MESSAGES.bounce.strong), reasons(bounced));
  // 0.5 s: shorter than any human rep (MIN_OWN_REP_MS), so not counted at all, the first rep too. Stricter than a tip.
  const blur = run(pushup, pushSet([80, 80], { bounce: true, secs: 0.5 })).reps;
  assert.equal(blur.length, 2);
  assert.ok(blur.every((r) => !r.valid && r.reason === TOO_FAST), reasons(blur));
  const clean = run(pushup, pushSet([80, 80])).reps;
  assert.ok(clean.every((r) => r.reason === null), reasons(clean));
});

test('support, push-up: noisy hidden joints never reject clean reps (5 seeds)', () => {
  for (let seed = 20; seed < 25; seed++) {
    const { reps } = run(pushup, pushSet([80, 80, 80], { legs: 'loose', seed }));
    assert.equal(reps.length, 3, `seed ${seed}`);
    assert.ok(reps.every((r) => r.valid), `seed ${seed}: ${reasons(reps)}`);
  }
});

test('support, push-up family: every variant keeps counting clean reps with hidden legs', () => {
  for (const ex of [diamondPushup, REFEREES.wide_pushup, REFEREES.knuckle_pushup, REFEREES.decline_pushup]) {
    const { reps } = run(ex, pushSet([80, 80], { legs: 'hidden' }));
    assert.equal(reps.length, 2, ex.id);
    assert.ok(reps.every((r) => r.valid), `${ex.id}: ${reasons(reps)}`);
  }
  for (const ex of [wallPushup, pikePushup]) assert.ok(!ex.support!.cheats.includes('knees_down'), ex.id);
});

test('support is opt-in: without it the referee behaves as before (phone app)', () => {
  const frames = pushSet([80, 80], { knees: true });
  const before = run(pushup, frames, false);
  assert.ok(before.lives.every((l) => l.tip === null));
  assert.ok(before.reps.every((r) => r.reason !== CHEAT_MESSAGES.knees_down.strong));
});

// ---------- squats ----------

type SquatOpts = { lean?: number; anchor?: boolean; onKnees?: boolean; cave?: number };

/** Knee angle -> body. Shin takes 30% of the bend, thigh the rest; the torso leans forward with the thigh. */
function squatBody(kneeDeg: number, o: SquatOpts & { front?: boolean } = {}): Body {
  const bend = 180 - kneeDeg, shin = 0.3 * bend * RAD, thigh = 0.7 * bend * RAD;
  const A: P = [0, 0.08];
  const K: P = [A[0] + SHIN * Math.sin(shin), A[1] + SHIN * Math.cos(shin)];
  const H: P = [K[0] - THIGH * Math.sin(thigh), K[1] + THIGH * Math.cos(thigh)];
  const beta = ((o.lean ?? 5) + 0.45 * 0.7 * bend) * RAD;
  const S: P = [H[0] + TORSO * Math.sin(beta), H[1] + TORSO * Math.cos(beta)];
  const W: P = o.anchor ? [0.75, 0.95] : o.onKnees && bend > 50 ? add(K, [0.04, 0.03]) : add(S, [0.6, -0.05]);
  const E = along(S, W, 0.5);
  if (!o.front) return bothSides({ shoulder: S, elbow: E, wrist: W, hip: H, knee: K, ankle: A, heel: add(A, [-0.05, -0.06]), foot_index: add(A, [0.15, -0.06]), nose: add(S, [0.08, 0.2]) } as Record<string, P>);
  // Front view: x = the person's left-right. Feet 0.42 m apart; knees track the feet unless `cave` pulls them in.
  const cave = 1 - (o.cave ?? 0) * Math.min(1, bend / 120);
  const out: Body = { nose: [0, S[1] + 0.2] };
  for (const [side, sgn] of [['left', 1], ['right', -1]] as const) {
    out[`${side}_ankle`] = [0.21 * sgn, A[1]];
    out[`${side}_heel`] = [0.21 * sgn, A[1] - 0.04];
    out[`${side}_foot_index`] = [0.23 * sgn, A[1] - 0.06];
    out[`${side}_knee`] = [0.21 * sgn * cave, K[1]];
    out[`${side}_hip`] = [0.15 * sgn, H[1]];
    out[`${side}_shoulder`] = [0.2 * sgn, S[1]];
    out[`${side}_elbow`] = [0.2 * sgn, S[1] - 0.02];
    out[`${side}_wrist`] = [0.2 * sgn, S[1] - 0.05];
  }
  return out;
}

function squatSet(bottoms: number[], o: SquatOpts & Cam & { per?: (i: number) => SquatOpts } = {}): Frame[] {
  const n = rng(o.seed ?? 2);
  const cam = { ...o, floor: 0.95 };
  const out: Frame[] = [];
  let t = 0;
  const push = (a: number, i: number) => {
    const f = toFrame(t, squatBody(a, { ...o, ...o.per?.(i) }), cam, n);
    if (o.front) for (const j of Object.values(f.j)) j![0] = 0.5 + (j![0] - 0.8); // centre the front view
    out.push(f); t += DT;
  };
  for (let k = 0; k < 45; k++) push(178, 0);
  bottoms.forEach((b, i) => {
    for (let k = 1; k <= 60; k++) push(178 - ((178 - b) * (1 - Math.cos((2 * Math.PI * k) / 60))) / 2, i);
    for (let k = 0; k < 24; k++) push(178, i);
  });
  return out;
}

for (const legs of ['seen', 'loose', 'hidden'] as const) {
  test(`support, squat, legs ${legs}: deep reps count`, () => {
    const { reps, lives } = run(squat, squatSet([40, 40, 40], { legs }));
    assert.equal(reps.length, 3);
    assert.ok(reps.every((r) => r.valid), reasons(reps));
    if (legs !== 'seen') assert.ok(lives.some((l) => l.tip === LEGS_HIDDEN_TIP));
  });

  test(`support, squat, legs ${legs}: a too-shallow squat is not counted (knees hidden: ignored, never rejected)`, () => {
    const { reps } = run(squat, squatSet([40, 140, 40], { legs }));
    if (legs === 'seen') {
      assert.equal(reps.length, 3, reasons(reps));
      assert.deepEqual(reps.map((r) => r.valid), [true, false, true], reasons(reps));
      assert.equal(reps[1].reason, SQUAT_TOO_SHALLOW);
    } else {
      assert.equal(reps.length, 2, reasons(reps));
      assert.ok(reps.every((r) => r.valid), reasons(reps));
    }
  });

  test(`support, squat, legs ${legs}: a partial squat (knee 110°) counts, with a tip`, () => {
    const { reps } = run(squat, squatSet([40, 110, 40], { legs }));
    assert.equal(reps.length, 3, reasons(reps));
    assert.ok(reps.every((r) => r.valid), reasons(reps));
    assert.equal(reps[1].reason, SQUAT_PARTIAL_TIP);
  });
}

test('support, squat: front view with hidden legs still counts (knee angle from the hip drop)', () => {
  const { reps } = run(squat, squatSet([40, 40], { legs: 'hidden', front: true }));
  assert.equal(reps.length, 2);
  assert.ok(reps.every((r) => r.valid), reasons(reps));
});

test('support, squat: a hand held on a chair or wall is caught [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps } = run(squat, squatSet([40, 40], { anchor: true, legs: 'hidden' }));
  assert.equal(reps.length, 2);
  assert.ok(reps.every((r) => !r.valid && r.reason === CHEAT_MESSAGES.hand_anchor.strong), reasons(reps));
});

test('support, squat: hands pressing on the knees are caught [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps } = run(squat, squatSet([40, 40], { onKnees: true }));
  assert.equal(reps.length, 2);
  assert.ok(reps.every((r) => !r.valid && r.reason === CHEAT_MESSAGES.hands_on_knees.strong), reasons(reps));
});

test('support, squat: knees caving in (front view) are caught; knees over the toes are not [ENFORCE on]', (t) => {
    enforceIn(t);
  const caved = run(squat, squatSet([40, 40], { front: true, cave: 0.6 })).reps;
  assert.equal(caved.length, 2);
  assert.ok(caved.every((r) => !r.valid && r.reason === CHEAT_MESSAGES.knee_cave.strong), reasons(caved));
  const clean = run(squat, squatSet([40, 40], { front: true })).reps;
  assert.ok(clean.every((r) => r.valid), reasons(clean));
});

test('support, squat: leaning on a wall from the start: reps wait for standing up straight [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps, lives } = run(squat, squatSet([40, 40], { lean: 40 }));
  assert.ok(lives.some((l) => l.banner === NOT_STANDING));
  assert.ok(reps.every((r) => !r.valid), reasons(reps));
});

test('support, squat: leaning on something between reps is caught [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps } = run(squat, squatSet([40, 40, 40], { per: (i) => ({ lean: i === 1 ? 42 : 5 }) }));
  assert.equal(reps[0].valid, true, reasons(reps));
  assert.equal(reps[1].reason, CHEAT_MESSAGES.lean.strong, reasons(reps));
  // Leaning at the top closes the standing gate (support/squat.ts). Since #32 the next squat, started right after
  // standing straight again, is counted (no dead time after a rejected rep; retroactive first rep).
  assert.equal(reps.length, 3, reasons(reps));
  assert.equal(reps[2].valid, true, reasons(reps));
});

test('support, squat: noisy hidden joints never reject clean reps (5 seeds)', () => {
  for (let seed = 30; seed < 35; seed++) {
    const { reps } = run(squat, squatSet([40, 40, 40], { legs: 'loose', seed }));
    assert.equal(reps.length, 3, `seed ${seed}`);
    assert.ok(reps.every((r) => r.valid), `seed ${seed}: ${reasons(reps)}`);
  }
});

// ---------- plank (forearms) ----------

function plankBody(o: { knees?: boolean; sag?: number } = {}): Body {
  const E: P = [0, 0.03], S: P = [0, 0.33], W: P = [0.27, 0.03];
  let H: P, K: P, A: P;
  if (o.knees) {
    K = [S[0] - Math.sqrt(0.95 ** 2 - (S[1] - 0.05) ** 2), 0.05]; H = along(S, K, TORSO / 0.95); A = add(K, [-0.4, 0.02]);
  } else {
    A = [S[0] - Math.sqrt(1.4 ** 2 - (S[1] - 0.08) ** 2), 0.08]; H = along(S, A, TORSO / 1.4); K = along(S, A, 0.95 / 1.4);
  }
  const sag = o.sag ?? 0;
  return bothSides({ shoulder: S, elbow: E, wrist: W, hip: [H[0], H[1] - sag], knee: [K[0], K[1] - sag / 2], ankle: A, heel: add(A, [0.02, 0.04]), foot_index: add(A, [-0.03, -0.06]), nose: add(S, [0.2, -0.02]) } as Record<string, P>);
}

function plankSet(seconds: number, o: { knees?: boolean; sag?: number } & Cam = {}): Frame[] {
  const n = rng(o.seed ?? 5);
  return Array.from({ length: Math.round(seconds * FPS) }, (_, k) => toFrame(k * DT, plankBody(o), o, n));
}

for (const legs of ['seen', 'loose', 'hidden'] as const) {
  test(`support, plank, legs ${legs}: a straight hold counts`, () => {
    const { reps } = run(plank, plankSet(7, { legs }));
    assert.ok(reps.length >= 3, `${reps.length} units`);
    assert.ok(reps.every((r) => r.valid), reasons(reps));
  });
}

test('support, plank: resting on the knees (seen) is not counted [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps } = run(plank, plankSet(7, { knees: true }));
  assert.ok(reps.length >= 3);
  assert.ok(reps.every((r) => !r.valid && /knees/i.test(r.reason ?? '')), reasons(reps));
});

test('support, plank: knees hidden and maybe down: counted with a tip, never a wrong rejection', () => {
  const { reps } = run(plank, plankSet(7, { knees: true, legs: 'hidden' }));
  assert.ok(reps.length >= 3);
  assert.ok(reps.every((r) => r.valid || /knees|sagging/i.test(r.reason ?? '')), reasons(reps));
  assert.ok(reps.some((r) => /knees/i.test(r.reason ?? '')), 'a knee tip is shown');
});

test('support, plank, legs hidden: hips sagging are still caught [ENFORCE on]', (t) => {
    enforceIn(t);
  const { reps } = run(plank, plankSet(7, { legs: 'hidden', sag: 0.16 }));
  assert.ok(reps.length >= 3);
  assert.ok(reps.some((r) => !r.valid && /sagging/i.test(r.reason ?? '')), reasons(reps));
});

// ---------- the false-alarm guards ----------

test('support: grade has hysteresis (no flicker on the edge)', () => {
  assert.equal(grade(29, 30, 34, 'above', 0), 0);
  assert.equal(grade(30, 30, 34, 'above', 0), 1);
  assert.equal(grade(34, 30, 34, 'above', 1), 2);
  assert.equal(grade(33.5, 30, 34, 'above', 2), 2, 'held: must come back past the limit by the margin');
  assert.equal(grade(32.5, 30, 34, 'above', 2), 1);
  assert.equal(grade(0.15, 0.35, 0.2, 'below', 0), 2);
  assert.equal(grade(0.3, 0.35, 0.2, 'below', 0), 1);
});

test('support: a latch needs the signal several frames in a row; one-frame spikes and gaps (null) change nothing', () => {
  const l = createLatch(4);
  for (const v of [2, 0, 2, 2, 0, 2, null, 2] as const) l.push(v);
  assert.equal(l.level, 0);
  for (let i = 0; i < 4; i++) l.push(2);
  assert.equal(l.level, 2);
  l.push(0); l.push(0); l.push(null); l.push(0); l.push(0); l.push(0);
  assert.equal(l.level, 2, 'a gap restarts the run: clears only after 4 known clean frames in a row');
  l.push(0);
  assert.equal(l.level, 0);
});

test('support: standing up (not in position) never shows a hip-line fault from the inferred legs', () => {
  const frames = squatSet([178], { legs: 'hidden' }).slice(0, 40);
  const { lives } = run(pushup, frames);
  assert.ok(lives.every((l) => !/sagging|too high/i.test(l.banner ?? '')), JSON.stringify(lives.map((l) => l.banner)));
});

// ---------- default: tips only (real videos, Dec 2026) ----------

test('support, tips only (default): every cheat keeps the rep counted, with its tip, and never shows a red banner', () => {
  assert.equal(SUPPORT.ENFORCE, false);
  const cases: [Exercise, Frame[], string][] = [
    // A knee push-up with the legs seen is NOT a tip any more: the strict knee check voids it (knee-pushup.test.ts).
    [pushup, pushSet([80, 80], { knees: true, legs: 'hidden' }), CHEAT_MESSAGES.knees_down.weak],
    [pushup, pushSet([80, 80], { hands: 0.45 }), CHEAT_MESSAGES.hands_raised.weak],
    [pushup, pushSet([80, 80], { thigh: true }), CHEAT_MESSAGES.hand_on_thigh.weak],
    [squat, squatSet([40, 40], { anchor: true, legs: 'hidden' }), CHEAT_MESSAGES.hand_anchor.weak],
    [squat, squatSet([40, 40], { onKnees: true }), CHEAT_MESSAGES.hands_on_knees.weak],
    [squat, squatSet([40, 40], { front: true, cave: 0.6 }), CHEAT_MESSAGES.knee_cave.weak],
  ];
  for (const [ex, frames, tip] of cases) {
    const { reps, lives } = run(ex, frames);
    assert.ok(reps.length >= 1, tip);
    assert.ok(reps.every((r) => r.valid), `${tip}: ${reasons(reps)}`);
    assert.ok(reps.some((r) => r.reason === tip), `${tip}: ${reasons(reps)}`);
    assert.ok(lives.every((l) => l.level !== 'bad'), `${tip}: never red`);
    // Per-frame cheats also show live as the calm tip (the hand-on-a-support check and the hidden-knee torso angle
    // are judged per rep).
    if (tip !== CHEAT_MESSAGES.hand_anchor.weak && tip !== CHEAT_MESSAGES.knees_down.weak) assert.ok(lives.some((l) => l.tip === tip), `${tip}: shown live as the calm tip`);
  }
  const plankKnees = run(plank, plankSet(7, { knees: true })).reps;
  assert.ok(plankKnees.every((r) => r.valid), reasons(plankKnees));
  const leaning = run(squat, squatSet([40, 40], { lean: 40 })).reps;
  assert.ok(leaning.every((r) => r.valid), reasons(leaning));
});
