// Synthetic pull-up and dip sets seen by a REAL-LIKE PHONE CAMERA (perspective pinhole, any position, tilt and roll),
// for tests/pullup-any-angle.test.ts. SYNTHETIC, not recordings.
//
// Why: a real phone on the floor about 1 m away, looking UP at someone doing pull-ups (bar and hands cut off at the top
// of the picture) counted nothing (Dec 2026). The older generator (cycle-synth.ts) is orthographic and keeps the
// wrists in view, so it could not show that.
//
// A 3D stick body in metres (x across, y up, z = the way the person faces; upper arm 0.3, forearm 0.28, torso 0.5) is
// driven by the elbow angle, then projected by a pinhole camera: x, y in image units with 1 = picture height (x is
// already multiplied by width / height, as in the app), y down. A point outside the picture is "cut off": low
// visibility (the detector gives up on it). The frame also carries world landmarks like MediaPipe's: metres, origin
// between the hips, camera axes (x right, y down, z away). Note: hip-centred, so the whole body rising is NOT in them.
import { createSession, dip, pullup } from '../index.ts';
import type { Live } from '../session.ts';
import type { Frame, Joint, RepEvent, Vec } from '../types.ts';

const FPS = 30, DT = 1000 / FPS, RAD = Math.PI / 180;
const U = 0.3, F = 0.28, TORSO = 0.5, THIGH = 0.45, SHIN = 0.45;
type P3 = [x: number, y: number, z: number];
type Body = Partial<Record<Joint, P3>>;

export type CamPose = {
  /** Camera position, metres. */
  pos: P3;
  /** Point the camera looks at. */
  at: P3;
  /** Turned around the viewing axis, degrees (90 = phone on its side, picture not turned back). */
  roll?: number;
  /** Vertical field of view, degrees (a phone's main camera held upright: about 69). */
  vfov?: number;
  /** Picture width / height (9/16 = phone upright). */
  aspect?: number;
};

/** Named camera set-ups used by the tests. */
export const CAMS: Record<string, { pullup: CamPose; dip: CamPose }> = {
  // Phone on the floor about 1.2 m in front, looking up: the bar and the hands are cut off at the top, the head too at
  // the top of each pull-up (the real video).
  floor: {
    pullup: { pos: [0, 0.05, 1.2], at: [0, 0.05 + 1.2 * Math.tan(25.5 * RAD), 0], vfov: 69, aspect: 9 / 16 },
    dip: { pos: [0, 0.05, 1.4], at: [0, 0.05 + 1.4 * Math.tan(24 * RAD), 0], vfov: 69, aspect: 9 / 16 },
  },
  // Phone upright on a shelf 2 m in front, chest height.
  front: {
    pullup: { pos: [0, 1.2, 2.0], at: [0, 1.6, 0], vfov: 69, aspect: 9 / 16 },
    dip: { pos: [0, 1.1, 2.0], at: [0, 1.3, 0], vfov: 69, aspect: 9 / 16 },
  },
  // At the side, 2.2 m away.
  side: {
    pullup: { pos: [2.2, 1.2, 0.1], at: [0, 1.6, 0], vfov: 69, aspect: 9 / 16 },
    dip: { pos: [2.2, 1.1, 0.1], at: [0, 1.3, 0], vfov: 69, aspect: 9 / 16 },
  },
  // Front, phone lying on its side: the person appears turned 90° in the picture.
  rotated: {
    pullup: { pos: [0, 1.2, 2.2], at: [0, 1.6, 0], roll: 90, vfov: 69, aspect: 16 / 9 },
    dip: { pos: [0, 1.1, 2.2], at: [0, 1.3, 0], roll: 90, vfov: 69, aspect: 16 / 9 },
  },
  // Close, 1 m in front at shoulder height: hips and legs out of the picture at the hang (dips: the hands cut off at the
  // bottom). Closer than this an upright phone loses the elbows at the sides.
  close: {
    pullup: { pos: [0, 1.85, 1.0], at: [0, 1.85, 0], vfov: 69, aspect: 9 / 16 },
    dip: { pos: [0, 1.8, 1.0], at: [0, 1.8, 0], vfov: 69, aspect: 9 / 16 },
  },
  // Behind, 2 m (the face is not seen).
  back: {
    pullup: { pos: [0, 1.2, -2.0], at: [0, 1.6, 0], vfov: 69, aspect: 9 / 16 },
    dip: { pos: [0, 1.1, -2.0], at: [0, 1.3, 0], vfov: 69, aspect: 9 / 16 },
  },
};

/**
 * Phone BEHIND the user, on the floor (5 cm up), tilted UP at `pitch` degrees, `dist` metres behind the bar. The face
 * is never seen; strong perspective (the torso looks short). For tests/pullup-back-low.test.ts.
 */
export const backLow = (dist: number, pitch: number, o: { aspect?: number; vfov?: number } = {}): CamPose =>
  ({ pos: [0, 0.05, -dist], at: [0, 0.05 + dist * Math.tan(pitch * RAD), 0], vfov: o.vfov ?? 69, aspect: o.aspect ?? 9 / 16 });

/** The behind-and-low set-ups (pull-ups only), kept apart from CAMS so the every-camera tests above stay as they were. */
export const BACK_CAMS: Record<string, CamPose> = {
  // The guide's set-up: 1.8 m behind, tilted up 30°: hands on the bar, head and shoulders in view.
  guide: backLow(1.8, 30),
  // Nearer and flatter: the wrists are cut off at the top of the picture.
  wristsCut: backLow(1.6, 18),
  // 2 m back, steep (the body small and foreshortened).
  steep: backLow(2.0, 38),
  // Landscape phone (narrower up-down view): further back, 2.6 m, tilted 40°.
  landscape: backLow(2.6, 40, { aspect: 16 / 9, vfov: 45 }),
};

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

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

const reach = (elbowDeg: number) => Math.sqrt(U * U + F * F - 2 * U * F * Math.cos(elbowDeg * RAD));

/** Elbow of a 2-link arm in the x-y plane from shoulder s to hand w, bent outward (sign `out` across). */
function elbowAt(s: P3, w: P3, out: number): P3 {
  const dx = w[0] - s[0], dy = w[1] - s[1], d = Math.hypot(dx, dy);
  const a = (U * U - F * F + d * d) / (2 * d), h = Math.sqrt(Math.max(0, U * U - a * a));
  const mx = s[0] + (a * dx) / d, my = s[1] + (a * dy) / d;
  // Perpendicular in the plane, pointing outward (away from the body's middle); elbows also drift a bit forward.
  let px = -dy / d, py = dx / d;
  if (px * out < 0) { px = -px; py = -py; }
  return [mx + h * px, my + h * py, 0.25 * h];
}

/** Ears either side of the head centre (seen from the front, the back and the side). */
function ears(b: Body, head: P3) {
  b.left_ear = [head[0] + 0.075, head[1], head[2] - 0.01];
  b.right_ear = [head[0] - 0.075, head[1], head[2] - 0.01];
}

function legs(b: Body, hipMid: P3, back = 0, bend = 0) {
  for (const z of [1, -1]) {
    const side = z > 0 ? 'left' : 'right';
    const hip: P3 = [hipMid[0] + 0.14 * z, hipMid[1], hipMid[2]];
    b[`${side}_hip`] = hip;
    b[`${side}_knee`] = [hip[0] - 0.02 * z, hip[1] - THIGH * (1 - bend * 0.3), hip[2] + 0.05 - bend * 0.25];
    b[`${side}_ankle`] = [hip[0] - 0.02 * z, hip[1] - THIGH * (1 - bend * 0.3) - SHIN * (1 - bend * 0.5), hip[2] - back - bend * 0.35];
  }
}

function standing(): Body {
  const b: Body = {};
  for (const z of [1, -1]) {
    const side = z > 0 ? 'left' : 'right';
    b[`${side}_shoulder`] = [0.19 * z, 1.45, 0];
    b[`${side}_elbow`] = [0.21 * z, 1.15, 0.02];
    b[`${side}_wrist`] = [0.22 * z, 0.87, 0.05];
  }
  b.nose = [0, 1.69, 0.09];
  ears(b, [0, 1.69, 0]);
  legs(b, [0, 0.95, 0]);
  return b;
}

/**
 * Top of a clean pull-up with this wide grip (hands 0.72 m apart): elbow 54° puts the nose about 4 cm over the bar and
 * the shoulders about 20 cm under it.
 */
export const PULL_TOP = 54;

/** Hanging from a bar 2.2 m high at an elbow angle (170 = dead hang, PULL_TOP = chin just over the bar). */
function pullBody(elbowDeg: number, swing = 0): Body {
  const BAR = 2.2, b: Body = {};
  let shY = 0;
  for (const z of [1, -1]) {
    const side = z > 0 ? 'left' : 'right';
    const hand: P3 = [0.36 * z, BAR, 0], d = reach(elbowDeg), dx = hand[0] - 0.19 * z;
    shY = BAR - Math.sqrt(Math.max(0.0001, d * d - dx * dx));
    const s: P3 = [0.19 * z, shY, 0];
    b[`${side}_shoulder`] = s; b[`${side}_wrist`] = hand; b[`${side}_elbow`] = elbowAt(s, hand, z);
  }
  b.nose = [0, shY + 0.24, 0.09];
  ears(b, [0, shY + 0.25, 0]);
  legs(b, [swing, shY - TORSO, 0]);
  return b;
}

/** Dip on bars 1.1 m high at an elbow angle (170 = arms locked, 90 = shoulders at elbow level). Forearms vertical. */
function dipBody(elbowDeg: number): Body {
  const B = 1.1, th = (180 - elbowDeg) * RAD, b: Body = {};
  let S: P3 = [0, 0, 0];
  for (const z of [1, -1]) {
    const side = z > 0 ? 'left' : 'right';
    const W: P3 = [0.25 * z, B, 0], E: P3 = [0.25 * z, B + F, -0.02];
    // The upper arm swings back as the body goes down: the shoulder moves forward of the elbow and drops.
    S = [0.2 * z, E[1] + U * Math.cos(th), E[2] + U * Math.sin(th)];
    b[`${side}_wrist`] = W; b[`${side}_elbow`] = E; b[`${side}_shoulder`] = S;
  }
  b.nose = [0, S[1] + 0.24, S[2] + 0.1];
  ears(b, [0, S[1] + 0.25, S[2]]);
  legs(b, [0, S[1] - TORSO, S[2] - 0.08], 0.1, 0.8);
  return b;
}

/**
 * Someone walking across between the phone and the athlete (standing, arms swinging), halfway to the camera, so their
 * body is bigger in the picture. `s` seconds into a crossing of `dur` seconds.
 */
function passerBody(s: number, dur: number, cam: CamPose, o: { armsUp?: boolean; dist?: number; cross?: number } = {}): Body {
  const b = standing(), k = s / dur;
  // Arms up (reaching for the bar, stretching): elbows above the shoulders, like a hang.
  if (o.armsUp) for (const z of [1, -1]) {
    const side = z > 0 ? 'left' : 'right';
    b[`${side}_elbow`] = [0.24 * z, 1.73, 0.02];
    b[`${side}_wrist`] = [0.27 * z, 2.0, 0.04];
  }
  // Part of the way to the phone (o.dist, default halfway), crossing o.cross metres (default 1.2) of the picture.
  const f = o.dist ?? 0.5;
  const z = cam.pos[2] * f, x = cam.pos[0] * f + (k - 0.5) * (o.cross ?? 1.2);
  const sw = o.armsUp ? 0 : 0.35 * Math.sin(s * 6);
  for (const key of Object.keys(b) as Joint[]) {
    const p = b[key]!;
    b[key] = [p[0] + x, p[1], p[2] + z + (key.includes('wrist') || key.includes('elbow') ? sw * (key.startsWith('left') ? 1 : -1) * 0.5 : 0)];
  }
  return b;
}

export type Shot = {
  cam: CamPose;
  seed?: number;
  /** Noise on every picture point, in picture heights. */
  jitter?: number;
  /** Noise on world points, metres. */
  worldJitter?: number;
  /** No world landmarks (2D only). */
  no3d?: boolean;
  /**
   * Backlit / dark scene (a silhouette): every joint in the picture gets a visibility between lo and hi (random per
   * frame, so it flickers across the 0.4 / 0.6 thresholds), and with probability `flicker` a frame is garbage: the
   * arms are thrown about by about `throwBy` picture heights (the figure jumping between arms, a trapezoid, a line).
   */
  dim?: { lo: number; hi: number; flicker?: number; throwBy?: number };
  /** Include the ears (as the web does). */
  ears?: boolean;
  /** Every left/right label swapped (how a detector may label a body seen from behind). */
  swap?: boolean;
  /** Per frame, the chance that the left/right labels flip (whole body, or `arms` only) for that frame. */
  flip?: number;
  flipArms?: boolean;
};

const mirror = (k: string) => (k.startsWith('left_') ? `right_${k.slice(5)}` : k.startsWith('right_') ? `left_${k.slice(6)}` : k);
/** The same frame with left and right labels swapped (all joints, or only the arms). */
export function swapLabels(f: Frame, armsOnly = false): Frame {
  const sw = <T,>(o: Partial<Record<Joint, T>>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [armsOnly && !/elbow|wrist/.test(k) ? k : mirror(k), v])) as Partial<Record<Joint, T>>;
  return f.w ? { t: f.t, j: sw(f.j), w: sw(f.w) } : { t: f.t, j: sw(f.j) };
}

/** Projects a body through the camera. Cut-off and hidden points get a low visibility, like the detector. */
export function shoot(t: number, b: Body, shot: Shot, n: () => number, camShift: P3 = [0, 0, 0]): Frame {
  const c = shot.cam, aspect = c.aspect ?? 9 / 16, vf = (c.vfov ?? 69) * RAD;
  const pos: P3 = [c.pos[0] + camShift[0], c.pos[1] + camShift[1], c.pos[2] + camShift[2]];
  const at: P3 = [c.at[0] + camShift[0], c.at[1] + camShift[1], c.at[2] + camShift[2]];
  const fwd = norm(sub(at, pos));
  let right = norm(cross(fwd, [0, 1, 0]));
  let up = cross(right, fwd);
  const r = (c.roll ?? 0) * RAD;
  [right, up] = [
    [right[0] * Math.cos(r) + up[0] * Math.sin(r), right[1] * Math.cos(r) + up[1] * Math.sin(r), right[2] * Math.cos(r) + up[2] * Math.sin(r)],
    [up[0] * Math.cos(r) - right[0] * Math.sin(r), up[1] * Math.cos(r) - right[1] * Math.sin(r), up[2] * Math.cos(r) - right[2] * Math.sin(r)],
  ];
  const fy = 0.5 / Math.tan(vf / 2), jit = shot.jitter ?? 0.002, wj = shot.worldJitter ?? 0.008;
  const hipMid: P3 = b.left_hip && b.right_hip ? [(b.left_hip[0] + b.right_hip[0]) / 2, (b.left_hip[1] + b.right_hip[1]) / 2, (b.left_hip[2] + b.right_hip[2]) / 2] : [0, 1, 0];
  const j: Frame['j'] = {}, w: Partial<Record<Joint, Vec>> = {};
  // Which side of the body faces the camera (for far-side and face visibility).
  const toCam = norm(sub(pos, hipMid));
  const garbage = !!shot.dim?.flicker && Math.abs(n()) < shot.dim.flicker * 1.25; // P(|N| < 1.25 f) ~ f for small f
  for (const [name, p] of Object.entries(b) as [Joint, P3][]) {
    // Ears only when asked: older tests' noise streams stay exactly as they were.
    if (!shot.ears && name.endsWith('_ear')) continue;
    const d = sub(p, pos), zc = dot(d, fwd);
    const xn = dot(d, right) / Math.max(zc, 0.05), yn = dot(d, up) / Math.max(zc, 0.05);
    const x = aspect / 2 + fy * xn, y = 0.5 - fy * yn;
    const inside = zc > 0.1 && x >= 0 && x <= aspect && y >= 0 && y <= 1;
    let vis = inside ? 0.95 : 0.1;
    // Face away from the camera: the nose is not seen.
    if (name === 'nose' && toCam[2] < -0.3) vis = Math.min(vis, 0.1);
    // Ears: the far one is hidden side-on (below), both are seen from the front and the back.
    // Side view: the far side is partly hidden behind the body.
    const across = name.startsWith('left_') ? 1 : name.startsWith('right_') ? -1 : 0;
    if (across && Math.abs(toCam[0]) > 0.7 && Math.sign(toCam[0]) !== across) vis = Math.min(vis, 0.6);
    let [px, py] = [x + jit * n(), y + jit * n()];
    if (shot.dim && inside) {
      const u = Math.min(1, Math.max(0, 0.5 + 0.3 * n()));
      vis = Math.min(vis, shot.dim.lo + (shot.dim.hi - shot.dim.lo) * u);
      if (garbage && /elbow|wrist/.test(name)) { px += (shot.dim.throwBy ?? 0.08) * n(); py += (shot.dim.throwBy ?? 0.08) * n(); }
    }
    j[name] = [px, py, 0, vis];
    const rel = sub(p, hipMid);
    w[name] = [dot(rel, right) + wj * n(), -dot(rel, up) + wj * n(), dot(rel, fwd) + wj * n()];
  }
  let f: Frame = shot.no3d ? { t: Math.round(t), j } : { t: Math.round(t), j, w };
  if (shot.swap) f = swapLabels(f);
  if (shot.flip && Math.abs(n()) < shot.flip * 1.25) f = swapLabels(f, shot.flipArms); // P(|N| < 1.25 p) ~ p
  return f;
}

export type Rep = {
  top?: number; bottom?: number; up?: number; hold?: number; down?: number; rest?: number; swing?: number;
  /** Seconds with no detection at all (empty frames) at the start of the rest after this rep. */
  lost?: number;
  /** Seconds with no detection at the top of this rep (inside the hold). */
  lostTop?: number;
};

export type Plan = {
  /** Seconds walking about in front of the phone first. */
  walk?: number;
  stand?: number;
  mount?: number;
  /** Seconds holding the start position before the first rep. */
  settle?: number;
  /** Small random wobble of the elbow angle while holding (degrees). */
  wobble?: number;
  /** At this second after mounting, the phone is moved (knocked or adjusted) by `phoneShift` metres. */
  phoneAt?: number;
  phoneShift?: P3;
  /**
   * Another person walks between the phone and the athlete, `at` seconds into the settle, for `dur` seconds: the
   * detector follows them instead (one pose only), then the athlete again. Their body is nearer the phone (bigger).
   */
  passer?: { at: number; dur: number; armsUp?: boolean; dist?: number; cross?: number; slide?: number };
};

/** A set: (walk), stand, get on, hold the start, reps, get off, stand. */
export function cameraSet(kind: 'pullup' | 'dip', reps: Rep[], shot: Shot, plan: Plan = {}): Frame[] {
  const n = rng(shot.seed ?? 3), m = rng((shot.seed ?? 3) + 7);
  const out: Frame[] = [];
  let t = 0, shift: P3 = [0, 0, 0], mountedAt = -1;
  let dark = 0;
  const push = (b: Body) => {
    if (plan.phoneAt !== undefined && mountedAt >= 0 && t - mountedAt >= plan.phoneAt * 1000) shift = plan.phoneShift ?? [0.15, 0.1, 0];
    const p = plan.passer;
    const since = mountedAt >= 0 ? (t - mountedAt) / 1000 : -1;
    if (dark > 0) { out.push({ t: Math.round(t), j: {} }); dark -= DT; }
    else if (p && since >= p.at && since < p.at + p.dur) {
      // slide: the tracker does not jump to the passer, it drifts onto them over `slide` seconds and back (VIDEO mode).
      const u = since - p.at, w = p.slide ? Math.min(1, u / p.slide, (p.dur - u) / p.slide) : 1;
      const q = passerBody(u, p.dur, shot.cam, p);
      const m: Body = {};
      for (const k of Object.keys(b) as Joint[]) m[k] = q[k] ? [b[k]![0] * (1 - w) + q[k]![0] * w, b[k]![1] * (1 - w) + q[k]![1] * w, b[k]![2] * (1 - w) + q[k]![2] * w] : b[k];
      out.push(shoot(t, m, shot, n, shift));
    }
    else out.push(shoot(t, b, shot, n, shift));
    t += DT;
  };
  const rest = 170;
  const body = (e: number, swing = 0) => (kind === 'pullup' ? pullBody(e, swing) : dipBody(e));
  const blend = (a: Body, b: Body, w: number): Body => {
    const o: Body = {};
    for (const k of Object.keys(b) as Joint[]) o[k] = [a[k]![0] * (1 - w) + b[k]![0] * w, a[k]![1] * (1 - w) + b[k]![1] * w, a[k]![2] * (1 - w) + b[k]![2] * w];
    return o;
  };
  for (let k = 0; k < (plan.walk ?? 0) * FPS; k++) {
    const b = standing(), dx = 0.6 * Math.sin((k / FPS) * 1.5), dz = 0.4 * Math.sin((k / FPS) * 0.9);
    for (const key of Object.keys(b) as Joint[]) b[key] = [b[key]![0] + dx, b[key]![1] + 0.02 * Math.abs(Math.sin(k / 4)), b[key]![2] + dz];
    push(b);
  }
  for (let k = 0; k < (plan.stand ?? 1) * FPS; k++) push(standing());
  // Getting on: reach up / onto the bars, then settle into the start position.
  const mount = Math.round((plan.mount ?? 0.6) * FPS), mid = kind === 'pullup' ? 120 : 110;
  for (let k = 1; k <= mount; k++) push(blend(standing(), body(mid), k / mount));
  for (let k = 1; k <= 0.4 * FPS; k++) push(body(mid + (rest - mid) * (k / (0.4 * FPS))));
  mountedAt = t;
  const wob = () => (plan.wobble ? plan.wobble * m() : 0);
  for (let k = 0; k < (plan.settle ?? 2.2) * FPS; k++) push(body(rest + wob()));
  let from = rest;
  for (const r of reps) {
    const target = r.top ?? (kind === 'pullup' ? PULL_TOP : 90), back = r.bottom ?? rest;
    const ease = (a: number, b: number, s: number) => {
      const f = Math.round(s * FPS);
      for (let k = 1; k <= f; k++) push(body(a + (b - a) * ((1 - Math.cos(Math.PI * (k / f))) / 2), (r.swing ?? 0) * Math.sin(2 * Math.PI * (t / 1000) * 0.9)));
    };
    ease(from, target, r.up ?? 1.0);
    if (r.lostTop) dark = r.lostTop * 1000;
    for (let k = 0; k < ((r.hold ?? 0.25) + (r.lostTop ?? 0)) * FPS; k++) push(body(target, (r.swing ?? 0) * Math.sin(2 * Math.PI * (t / 1000) * 0.9)));
    ease(target, back, r.down ?? 1.2);
    if (r.lost) dark = r.lost * 1000;
    for (let k = 0; k < ((r.rest ?? 0.6) + (r.lost ?? 0)) * FPS; k++) push(body(back + wob(), (r.swing ?? 0) * Math.sin(2 * Math.PI * (t / 1000) * 0.9)));
    from = back;
  }
  for (let k = 1; k <= mount; k++) push(blend(body(from), standing(), k / mount));
  for (let k = 0; k < 1.5 * FPS; k++) push(standing());
  return out;
}

export function runCam(kind: 'pullup' | 'dip', frames: Frame[], aspect: number) {
  const s = createSession(kind === 'pullup' ? pullup : dip, aspect, { support: true, anyAngle: true });
  const lives: Live[] = frames.map((f) => s.push(f));
  const result = s.finish();
  return { reps: result.reps, lives, cues: result.cues ?? [], trace: s.trace };
}

export const showReps = (reps: RepEvent[]) => JSON.stringify(reps.map((r) => [r.valid, r.reason]));
