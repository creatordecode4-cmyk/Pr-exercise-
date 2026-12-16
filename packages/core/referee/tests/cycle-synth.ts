// Synthetic pull-up and dip sets for tests/pullup-dip.test.ts (support/cycle.ts). SYNTHETIC, not recordings.
// A stick body in metres (upper arm 0.3, forearm 0.28, torso 0.5, thigh 0.45, shin 0.45) is driven by the elbow
// angle with simple 2-link arm geometry and projected into the picture (y down, orthographic):
//   pull-up: hands fixed on a bar 2.2 m high; dead hang = elbow 170°, top = elbow 40° (nose about 0.04 m over the bar)
//   dip:     hands fixed on bars 1.1 m high (standing, the hands hang at 0.85 m), forearms vertical; top = elbow 170°, bottom = elbow 90° (shoulders at
//            elbow level)
// Views: 'side' (profile), 'front' (facing the phone), 'back' (nose not seen). Jitter = Gaussian noise on every
// point; "spikes" = single frames where one elbow jumps. Real recordings may differ.
import { createSession, dip, pullup } from '../index.ts';
import type { Live } from '../session.ts';
import type { JudgeOptions } from '../engine.ts';
import type { Frame, Joint, RepEvent } from '../types.ts';

const FPS = 30, DT = 1000 / FPS, RAD = Math.PI / 180, SCALE = 0.34;
const U = 0.3, F = 0.28, TORSO = 0.5, THIGH = 0.45, SHIN = 0.45;
type P2 = [across: number, up: number]; // metres in the picture plane: across (right), up from the floor
export type View = 'side' | 'front' | 'back';
type Body = Partial<Record<Joint, P2>>;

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

/** Shoulder-to-hand distance for an elbow angle. */
const reach = (elbowDeg: number) => Math.sqrt(U * U + F * F - 2 * U * F * Math.cos(elbowDeg * RAD));

/**
 * Elbow point of a 2-link arm from shoulder s to hand w, bent toward `out` (+1 / -1 across): of the two solutions, the
 * one further toward `out`. (Until the any-angle fix this picked by the sign of the rise instead, which in the front and
 * back views bent the elbows up above the bar at the top of a pull-up: a pose a body cannot make.)
 */
function elbowAt(s: P2, w: P2, out: number): P2 {
  const dx = w[0] - s[0], dy = w[1] - s[1], d = Math.hypot(dx, dy);
  const a = (U * U - F * F + d * d) / (2 * d), h = Math.sqrt(Math.max(0, U * U - a * a));
  const mx = s[0] + (a * dx) / d, my = s[1] + (a * dy) / d;
  const p1: P2 = [mx - (h * dy) / d, my + (h * dx) / d], p2: P2 = [mx + (h * dy) / d, my - (h * dx) / d];
  return out * (p1[0] - p2[0]) >= 0 ? p1 : p2;
}

/** Hang / pull at an elbow angle. `swing` moves the hips and legs sideways (m). `standing`: arms down, on the floor. */
function pullBody(elbowDeg: number, view: View, swing = 0, standing = false): Body {
  const BAR = 2.2, b: Body = {};
  const sides = view === 'side' ? [['left', 0.0], ['right', 0.0]] as const : [['left', 1], ['right', -1]] as const;
  let shY: number;
  for (const [side, z] of sides) {
    const handX = view === 'side' ? 0.04 : 0.36 * z, shX = view === 'side' ? 0 : 0.2 * z;
    if (standing) {
      shY = 1.45;
      b[`${side}_shoulder`] = [shX, shY]; b[`${side}_elbow`] = [shX + 0.02 * (z || 1), shY - U]; b[`${side}_wrist`] = [shX + 0.03 * (z || 1), shY - U - F];
      continue;
    }
    const d = reach(elbowDeg), dx = handX - shX;
    shY = BAR - Math.sqrt(Math.max(0.0001, d * d - dx * dx));
    const s: P2 = [shX, shY], w: P2 = [handX, BAR];
    b[`${side}_shoulder`] = s; b[`${side}_wrist`] = w;
    b[`${side}_elbow`] = elbowAt(s, w, view === 'side' ? 1 : z);
  }
  const sh = b.left_shoulder![1];
  const nose: P2 = [view === 'side' ? 0.09 : 0, sh + 0.24];
  b.nose = nose;
  const hipY = sh - TORSO;
  for (const [side, z] of sides) {
    const x = (view === 'side' ? 0 : 0.14 * z) + swing;
    b[`${side}_hip`] = [x, hipY];
    b[`${side}_knee`] = [x + (view === 'side' ? 0.05 : 0), hipY - THIGH];
    b[`${side}_ankle`] = [x, hipY - THIGH - SHIN];
  }
  return b;
}

/** Dip at an elbow angle: hands on bars 1.1 m high, forearms vertical, upper arm swings back. */
function dipBody(elbowDeg: number, view: View, standing = false): Body {
  const B = 1.1, th = (180 - elbowDeg) * RAD, b: Body = {};
  const sides = view === 'side' ? [['left', 0], ['right', 0]] as const : [['left', 1], ['right', -1]] as const;
  for (const [side, z] of sides) {
    if (standing) {
      const sx = view === 'side' ? 0 : 0.2 * z;
      b[`${side}_shoulder`] = [sx, 1.45]; b[`${side}_elbow`] = [sx, 1.15]; b[`${side}_wrist`] = [sx, 0.85];
      continue;
    }
    const wx = view === 'side' ? 0 : 0.25 * z;
    const W: P2 = [wx, B], E: P2 = [view === 'side' ? -0.02 : wx, B + F];
    // Side: the shoulder moves forward over the elbow; front: it stays above it (the movement is toward the camera).
    const S: P2 = view === 'side' ? [E[0] + U * Math.sin(th), E[1] + U * Math.cos(th)] : [0.2 * z, E[1] + U * Math.cos(th)];
    b[`${side}_wrist`] = W; b[`${side}_elbow`] = E; b[`${side}_shoulder`] = S;
  }
  const S = b.left_shoulder!;
  b.nose = [view === 'side' ? S[0] + 0.1 : 0, S[1] + 0.24];
  for (const [side, z] of sides) {
    const x = view === 'side' ? S[0] - 0.08 : 0.14 * z;
    const hipY = S[1] - TORSO;
    b[`${side}_hip`] = [x, hipY];
    b[`${side}_knee`] = [x + (view === 'side' ? 0.1 : 0), standing ? hipY - THIGH : hipY - THIGH * 0.7];
    b[`${side}_ankle`] = [x - (view === 'side' ? 0.25 : 0), standing ? hipY - THIGH - SHIN : hipY - THIGH * 0.7 - 0.2];
  }
  return b;
}

export type Cam = {
  view?: View; seed?: number;
  /** Noise on every point (metres). */
  jitter?: number;
  /** Chance per frame that one elbow point jumps by 0.08 m (a tracking glitch). */
  spikes?: number;
  /** Wrists hidden (below the detector's limit) while the nose is within this many metres of them: near the top of a pull-up the detector loses the hands on the bar. */
  hideWristsNearTop?: number;
  legsHidden?: boolean;
};

function project(t: number, b: Body, cam: Cam, n: () => number, u: () => number): Frame {
  const view = cam.view ?? 'side', j: Frame['j'] = {};
  const jit = cam.jitter ?? 0.004;
  for (const [name, [x, y]] of Object.entries(b) as [Joint, P2][]) {
    const part = name.replace(/^(left|right)_/, '');
    let vis = 0.95;
    if (name === 'nose' && view === 'back') vis = 0.1;
    if (view === 'side' && name.startsWith('right_')) vis = 0.6; // far side
    if (part === 'wrist' && cam.hideWristsNearTop !== undefined && b.nose && b.nose[1] > y - cam.hideWristsNearTop) vis = 0.2;
    if (cam.legsHidden && /hip|knee|ankle/.test(part)) vis = 0.2;
    let px = x, py = y;
    if (part === 'elbow' && cam.spikes && u() < cam.spikes) { px += 0.08; py -= 0.05; }
    j[name] = [0.85 + SCALE * px + jit * n(), 0.95 - SCALE * py + jit * n(), 0, vis];
  }
  return { t: Math.round(t), j };
}

export type Rep = { top?: number; bottom?: number; up?: number; hold?: number; down?: number; rest?: number; swing?: number };

/** Builds a set: stand, get on, hang, reps, get off. `make(elbow, extra)` gives the body. */
export function sequence(kind: 'pullup' | 'dip', reps: Rep[], cam: Cam = {}, o: { stand?: number; mount?: number; settle?: number; walk?: number } = {}): Frame[] {
  const n = rng(cam.seed ?? 3), u = (() => { const r = rng((cam.seed ?? 3) + 99); return () => (r() + 4) / 8; })();
  const view = cam.view ?? 'side';
  const out: Frame[] = [];
  let t = 0;
  const push = (b: Body) => { out.push(project(t, b, cam, n, u)); t += DT; };
  const body = (e: number, swing = 0) => (kind === 'pullup' ? pullBody(e, view, swing) : dipBody(e, view));
  const standing = () => (kind === 'pullup' ? pullBody(170, view, 0, true) : dipBody(170, view, true));
  const rest = 170;
  // Walking about in front of the phone first (arms down, moving sideways).
  for (let k = 0; k < (o.walk ?? 0) * FPS; k++) {
    const b = standing();
    const dx = 0.5 * Math.sin((k / FPS) * 1.5);
    for (const key of Object.keys(b) as Joint[]) b[key] = [b[key]![0] + dx, b[key]![1] + 0.02 * Math.abs(Math.sin(k / 4))];
    push(b);
  }
  for (let k = 0; k < (o.stand ?? 1) * FPS; k++) push(standing());
  // Getting on: jump into the hang / onto the bars (blend from standing to the start position, with a bounce).
  const mount = Math.round((o.mount ?? 0.6) * FPS);
  for (let k = 1; k <= mount; k++) {
    const a = standing(), b = body(kind === 'pullup' ? 120 : 110), w = k / mount;
    const m: Body = {};
    for (const key of Object.keys(b) as Joint[]) m[key] = [a[key]![0] * (1 - w) + b[key]![0] * w, a[key]![1] * (1 - w) + b[key]![1] * w];
    push(m);
  }
  for (let k = 1; k <= 0.4 * FPS; k++) push(body((kind === 'pullup' ? 120 : 110) + (rest - (kind === 'pullup' ? 120 : 110)) * (k / (0.4 * FPS))));
  for (let k = 0; k < (o.settle ?? 2.2) * FPS; k++) push(body(rest)); // holds the start ("Get ready") about 2 s
  let from = rest;
  for (const r of reps) {
    const target = r.top ?? (kind === 'pullup' ? 40 : 90);
    const back = r.bottom ?? rest;
    const ease = (a: number, b: number, s: number, sw = 0) => {
      const f = Math.round(s * FPS);
      for (let k = 1; k <= f; k++) {
        const w = (1 - Math.cos(Math.PI * (k / f))) / 2;
        push(body(a + (b - a) * w, sw * Math.sin(2 * Math.PI * (t / 1000) * 0.9)));
      }
    };
    ease(from, target, r.up ?? 1.0, r.swing);
    for (let k = 0; k < (r.hold ?? 0.25) * FPS; k++) push(body(target, (r.swing ?? 0) * Math.sin(2 * Math.PI * (t / 1000) * 0.9)));
    ease(target, back, r.down ?? 1.2, r.swing);
    for (let k = 0; k < (r.rest ?? 0.6) * FPS; k++) push(body(back, (r.swing ?? 0) * Math.sin(2 * Math.PI * (t / 1000) * 0.9)));
    from = back;
  }
  // Getting off: back to standing.
  for (let k = 1; k <= mount; k++) {
    const a = body(from), b = standing(), w = k / mount;
    const m: Body = {};
    for (const key of Object.keys(b) as Joint[]) m[key] = [a[key]![0] * (1 - w) + b[key]![0] * w, a[key]![1] * (1 - w) + b[key]![1] * w];
    push(m);
  }
  for (let k = 0; k < 1.5 * FPS; k++) push(standing());
  return out;
}

export const ASPECT = 16 / 9;
export function run(kind: 'pullup' | 'dip', frames: Frame[], support = true, opts: JudgeOptions = {}) {
  const s = createSession(kind === 'pullup' ? pullup : dip, ASPECT, { support, anyAngle: support, ...opts });
  const lives: Live[] = frames.map((f) => s.push(f));
  const result = s.finish();
  return { reps: result.reps, lives, cues: result.cues ?? [], trace: s.trace };
}
export const show = (reps: RepEvent[]) => JSON.stringify(reps.map((r) => [r.valid, r.reason]));
export const FOUR: Rep[] = [{}, {}, {}, {}];

