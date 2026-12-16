// Squat counting from the SIDE and the FRONT (support/squat.ts). SYNTHETIC landmark sequences, not recordings.
// A 3D stick body (metres: thigh 0.45, shin 0.45, torso 0.5, feet 0.42 apart) is turned to the camera (yaw 0 = side,
// 90 = front) and projected into the picture (y down), plus MediaPipe-style 3D "world" points (hip-centred, y down)
// whose depth axis is only half right, like a detector's guess. "Loose trousers" = leg points with middling
// confidence (0.55) that wobble; "hidden" = below the detector's 0.5 limit; "ankles" = only the feet hidden.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, FRONT_DEPTH_TIP, LEGS_HIDDEN_TIP, MIN_REP_MS, NOT_STANDING, SQUAT_PARTIAL_TIP, SQUAT_TOO_SHALLOW, squat } from '../index.ts';
import { SUPPORT } from '../support/config.ts';
import type { Frame, Joint, RepEvent, Vec } from '../types.ts';
import type { Live } from '../session.ts';

const FPS = 30, DT = 1000 / FPS, RAD = Math.PI / 180, SCALE = 0.36;
const TORSO = 0.5, THIGH = 0.45, SHIN = 0.45;
type P3 = [x: number, y: number, z: number]; // metres: x forward, y UP from the floor, z to the person's left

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

/** Knee angle -> 3D body. Shin takes 30% of the bend, thigh the rest; the torso leans forward with the thigh. */
function body(kneeDeg: number): Partial<Record<Joint, P3>> {
  const bend = 180 - kneeDeg, shin = 0.3 * bend * RAD, thigh = 0.7 * bend * RAD;
  const A = [0, 0.08], K = [A[0] + SHIN * Math.sin(shin), A[1] + SHIN * Math.cos(shin)];
  const H = [K[0] - THIGH * Math.sin(thigh), K[1] + THIGH * Math.cos(thigh)];
  const beta = (5 + 0.45 * 0.7 * bend) * RAD;
  const S = [H[0] + TORSO * Math.sin(beta), H[1] + TORSO * Math.cos(beta)];
  const out: Partial<Record<Joint, P3>> = { nose: [S[0] + 0.08, S[1] + 0.2, 0] };
  for (const [side, z] of [['left', 1], ['right', -1]] as const) {
    out[`${side}_ankle`] = [A[0], A[1], 0.21 * z];
    out[`${side}_heel`] = [A[0] - 0.05, A[1] - 0.06, 0.21 * z]; // flat foot: heel and toes on the floor
    out[`${side}_foot_index`] = [A[0] + 0.15, A[1] - 0.06, 0.23 * z];
    out[`${side}_knee`] = [K[0], K[1], 0.22 * z];
    out[`${side}_hip`] = [H[0], H[1], 0.15 * z];
    out[`${side}_shoulder`] = [S[0], S[1], 0.2 * z];
    out[`${side}_elbow`] = [S[0] + 0.3, S[1] - 0.03, 0.2 * z]; // arms reach forward for balance
    out[`${side}_wrist`] = [S[0] + 0.58, S[1] - 0.05, 0.18 * z];
  }
  return out;
}

const LEG = new Set(['knee', 'ankle', 'heel', 'foot_index']);
const FOOT = new Set(['ankle', 'heel', 'foot_index']);
type Legs = 'seen' | 'loose' | 'hidden' | 'ankles';
type Cam = {
  yaw?: number; legs?: Legs; world?: boolean; seed?: number;
  /** Phone shaking in the hand: picture offset amplitude (image heights). */
  shake?: number;
};

/** 3D body -> frame. yaw 0: side view (person faces right); 90: front view. */
function project(t: number, b: Partial<Record<Joint, P3>>, cam: Cam, n: () => number): Frame {
  const yaw = (cam.yaw ?? 0) * RAD, legs = cam.legs ?? 'seen';
  const hx = ((b.left_hip![0] + b.right_hip![0]) / 2), hy = ((b.left_hip![1] + b.right_hip![1]) / 2);
  const sh = cam.shake ?? 0, ts = t / 1000;
  const ox = sh * (Math.sin(2 * Math.PI * 5 * ts) + 0.5 * Math.sin(2 * Math.PI * 7.3 * ts + 1));
  const oy = sh * (Math.sin(2 * Math.PI * 6.1 * ts + 2) + 0.5 * Math.sin(2 * Math.PI * 8.7 * ts));
  const j: Frame['j'] = {}, w: Frame['w'] = {};
  for (const [name, [x, y, z]] of Object.entries(b) as [Joint, P3][]) {
    const part = name.replace(/^(left|right)_/, '');
    const leg = LEG.has(part);
    const vis = !leg ? 0.95
      : legs === 'seen' ? 0.95 : legs === 'loose' ? 0.55 : legs === 'hidden' ? 0.2 : FOOT.has(part) ? 0.3 : 0.95;
    const wob = leg && (legs === 'loose' || legs === 'hidden' || (legs === 'ankles' && FOOT.has(part))) ? 0.04 : 0.002;
    const across = x * Math.cos(yaw) - z * Math.sin(yaw); // picture right
    const depth = x * Math.sin(yaw) + z * Math.cos(yaw); // toward the camera
    j[name] = [0.5 + SCALE * across + ox + wob * n(), 0.95 - SCALE * y + oy + wob * n(), -depth, vis];
    if (cam.world) {
      const wx = (x - hx) * Math.cos(yaw) - z * Math.sin(yaw);
      w[name] = [wx + 0.01 * n(), -(y - hy) + 0.01 * n(), -0.5 * depth + 0.03 * n()] as Vec; // depth half right
    }
  }
  return { t: Math.round(t), j, ...(cam.world ? { w } : {}) };
}

/** Stand still `stand` s, then one squat per bottom angle (`secs` each, cosine), standing `rest` s after each. */
function set(bottoms: number[], cam: Cam = {}, o: { stand?: number; secs?: number; rest?: number; wiggle?: number } = {}): Frame[] {
  const n = rng(cam.seed ?? 7);
  const out: Frame[] = [];
  let t = 0;
  const push = (a: number) => { out.push(project(t, body(a), cam, n)); t += DT; };
  for (let k = 0; k < (o.stand ?? 1.5) * FPS; k++) push(178);
  for (const b of bottoms) {
    const frames = Math.round((o.secs ?? 2) * FPS);
    for (let k = 1; k <= frames; k++) {
      const u = k / frames;
      // `wiggle`: a small bounce near the bottom (degrees), the kind that used to count twice.
      const extra = o.wiggle ? o.wiggle * Math.sin(6 * Math.PI * u) * Math.sin(Math.PI * u) ** 4 : 0;
      push(178 - ((178 - b) * (1 - Math.cos(2 * Math.PI * u))) / 2 + extra);
    }
    for (let k = 0; k < (o.rest ?? 0.6) * FPS; k++) push(178);
  }
  return out;
}

function run(frames: Frame[]) {
  const s = createSession(squat, 16 / 9, { support: true, anyAngle: true });
  const lives: Live[] = frames.map((f) => s.push(f));
  return { reps: s.finish().reps, lives };
}
const reasons = (reps: RepEvent[]) => JSON.stringify(reps.map((r) => [r.valid, r.reason, r.angles.knee_min]));
const TEN = Array(10).fill(45); // knee 45°: hips below the knees (full depth)

// ---------- side view ----------

for (const legs of ['seen', 'loose', 'hidden', 'ankles'] as const) {
  for (const world of [false, true]) {
    test(`squat, side, legs ${legs}${world ? ', 3D' : ''}: 10 clean squats count 10`, () => {
      const { reps, lives } = run(set(TEN, { legs, world }));
      assert.equal(reps.length, 10, reasons(reps));
      assert.ok(reps.every((r) => r.valid && r.reason === null), reasons(reps));
      assert.ok(lives.every((l) => l.banner === null), 'no warning on a clean set');
      assert.ok(lives.slice(-5).every((l) => l.view === 'side'));
      assert.ok(lives.every((l) => l.tip !== FRONT_DEPTH_TIP));
    });
  }
}

test('squat, side: a wobble at the bottom is still ONE rep (the old double count)', () => {
  const { reps } = run(set([70, 70, 70, 70, 70], {}, { wiggle: 12 }));
  assert.equal(reps.length, 5, reasons(reps));
  assert.ok(reps.every((r) => r.valid), reasons(reps));
});

test('squat, side: slow squats with a long pause at the bottom count once each', () => {
  const { reps } = run(set([70, 70, 70], {}, { secs: 5 }));
  assert.equal(reps.length, 3, reasons(reps));
});

// ---------- front view ----------

for (const legs of ['seen', 'loose', 'hidden', 'ankles'] as const) {
  for (const world of [false, true]) {
    test(`squat, front, legs ${legs}${world ? ', 3D' : ''}: 10 clean squats count 10`, () => {
      const { reps, lives } = run(set(TEN, { yaw: 90, legs, world }));
      assert.equal(reps.length, 10, reasons(reps));
      assert.ok(reps.every((r) => r.valid), reasons(reps));
      assert.ok(lives.every((l) => l.banner === null), JSON.stringify(lives.find((l) => l.banner)?.banner));
      assert.ok(lives.slice(-5).every((l) => l.view === 'front'), 'Front view badge');
      // The depth tip, unless the calmer clothing tip is up.
      assert.ok(lives.slice(-5).every((l) => l.tip === FRONT_DEPTH_TIP || l.tip === LEGS_HIDDEN_TIP), JSON.stringify(lives.at(-1)?.tip));
      if (legs === 'seen') assert.ok(lives.slice(-5).every((l) => l.tip === FRONT_DEPTH_TIP));
    });
  }
}

test('squat, turned 45° (half way between front and side): 10 count 10', () => {
  for (const world of [false, true]) {
    const { reps } = run(set(TEN, { yaw: 45, world }));
    assert.equal(reps.length, 10, reasons(reps));
    assert.ok(reps.every((r) => r.valid), reasons(reps));
  }
});

// ---------- no movement, no count ----------

function still(seconds: number, cam: Cam): Frame[] {
  return set([], cam, { stand: seconds });
}

for (const yaw of [0, 90]) {
  for (const legs of ['seen', 'loose', 'hidden'] as const) {
    test(`squat, ${yaw ? 'front' : 'side'}, legs ${legs}: standing still 15 s counts nothing`, () => {
      const { reps, lives } = run(still(15, { yaw, legs, seed: 11 }));
      assert.equal(reps.length, 0, reasons(reps));
      assert.ok(lives.every((l) => l.phase === 'waiting' || l.phase === 'up'), 'not even an attempt');
    });

    test(`squat, ${yaw ? 'front' : 'side'}, legs ${legs}: a shaking phone counts nothing`, () => {
      for (const shake of [0.008, 0.015]) {
        const { reps, lives } = run(still(15, { yaw, legs, shake, seed: 12 }));
        assert.equal(reps.length, 0, `shake ${shake}: ${reasons(reps)}`);
        assert.ok(lives.every((l) => l.phase === 'waiting' || l.phase === 'up'), `shake ${shake}: no attempt`);
      }
    });
  }
}

test('squat: squats while the phone shakes still count, once each', () => {
  for (const [yaw, legs] of [[0, 'seen'], [90, 'seen'], [90, 'hidden']] as const) {
    const { reps } = run(set([70, 70, 70, 70, 70], { yaw, legs, shake: 0.008 }));
    assert.equal(reps.length, 5, `${yaw} ${legs}: ${reasons(reps)}`);
    assert.ok(reps.every((r) => r.valid), `${yaw} ${legs}: ${reasons(reps)}`);
  }
});

test('squat: walking across the picture makes no attempts', () => {
  const n = rng(3);
  const out: Frame[] = [];
  for (let k = 0; k < 8 * FPS; k++) {
    // Strolling across the picture at 0.5 m/s, upright, with a knee bend each 0.8 s step (down to ~138°: more than
    // the smallest attempt), the kind of movement that is neither standing still nor a squat.
    const b = body(178 - 40 * Math.abs(Math.sin((Math.PI * k) / 24)));
    const dx = -1.5 + 0.5 * (k / FPS);
    for (const v of Object.values(b)) v![0] += dx;
    out.push(project(k * DT, b, { yaw: 0 }, n));
  }
  const { reps, lives } = run(out);
  assert.equal(reps.length, 0, reasons(reps));
  assert.ok(lives.every((l) => l.phase === 'waiting' || l.phase === 'up'));
});

test('squat: a quick bob (down and up in 0.55 s) is not an attempt', () => {
  const { reps } = run(set([110, 110, 110], {}, { secs: 0.55, rest: 1 }));
  assert.equal(reps.length, 0, reasons(reps));
});

// ---------- depth rules ----------

for (const [yaw, legs] of [[0, 'seen'], [0, 'hidden'], [90, 'seen'], [90, 'hidden']] as const) {
  test(`squat, ${yaw ? 'front' : 'side'}, legs ${legs}: full, partial, too shallow and tiny dips follow the rules`, () => {
    const { reps } = run(set([45, 105, 140, 160, 45], { yaw, legs }));
    // 160 is a small dip (less than POSITION.MIN_RANGE_DEG): not an attempt at all.
    if (legs === 'seen') {
      assert.equal(reps.length, 4, reasons(reps));
      assert.deepEqual(reps.map((r) => r.valid), [true, true, false, true], reasons(reps));
      assert.equal(reps[2].reason, SQUAT_TOO_SHALLOW);
    } else {
      // Knees hidden: a very shallow dip reads shallower than it was (support/squat.ts dead band) and is ignored,
      // never wrongly rejected.
      assert.equal(reps.length, 3, reasons(reps));
      assert.ok(reps.every((r) => r.valid), reasons(reps));
    }
    assert.equal(reps[0].reason, null, 'full depth: no tip');
    assert.equal(reps[1].reason, SQUAT_PARTIAL_TIP, 'partial: counted with a tip');
    assert.equal(reps.at(-1)!.reason, null);
  });
}

test('squat: the minimum depth is the config value', () => {
  const min = SUPPORT.SQUAT_COUNT.MIN_KNEE_DEG;
  const f = squat.support!.faults!.find((x) => x.id === 'squat_depth')!;
  assert.equal(f.fail, min);
  const tip = squat.support!.faults!.find((x) => x.id === 'hip_below_knee')!;
  assert.ok(tip.fail < -1, 'full depth is a tip only: hips can never be more than one thigh above the knees');
  // The phone app (no support) keeps its old rules.
  assert.equal(squat.faults[0].id, 'hip_below_knee');
  assert.equal(squat.faults[0].fail, 0);
});

test('squat: faster than one rep per 0.8 s is not counted (the server rule)', () => {
  const { reps } = run(set([70, 70, 70], {}, { secs: 0.7, rest: 0 }));
  assert.ok(reps.slice(1).every((r) => !r.valid), reasons(reps));
  assert.equal(MIN_REP_MS, 800);
});

// ---------- posture gate ----------

test('squat: squatting straight away still counts the first squat (retroactive first rep); the tip says how to start', () => {
  // Squatting straight away: the first squat starts before the gate opens (HOLD_MS). Before #32 it was lost; now the
  // gate arms during it (in position, never out of it) and it counts when it ends.
  const { reps, lives } = run(set([70, 70], {}, { stand: 0.3 }));
  assert.equal(reps.length, 2, reasons(reps));
  assert.ok(reps.every((r) => r.valid), reasons(reps));
  assert.ok(lives.slice(0, 5).some((l) => l.tip === NOT_STANDING || l.inPosition === false));
});

test('squat: leaving the picture resets; coming back needs a new standing second', () => {
  const a = set([70, 70], { seed: 1 });
  const gone: Frame[] = Array.from({ length: FPS }, (_, k) => ({ t: Math.round(a.at(-1)!.t + (k + 1) * DT), j: {} }));
  const t0 = gone.at(-1)!.t;
  const b = set([70, 70], { seed: 2 }).map((f) => ({ ...f, t: f.t + t0 + Math.round(DT) }));
  const { reps } = run([...a, ...gone, ...b]);
  assert.equal(reps.length, 4, reasons(reps));
  assert.ok(reps.every((r) => r.valid), reasons(reps));
});
