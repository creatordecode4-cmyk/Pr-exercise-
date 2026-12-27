// SYNTHETIC push-up landmarks (a 2D stick body, side view, landscape picture, 30 fps, a little seeded noise). Not
// recordings. Shared by tests/pushup-form.test.ts and tools/make-fixtures.ts (docs/referee-fixtures).
import type { Frame, Joint } from '../types.ts';
import { rng } from './rep-synth.ts';

export const FPS = 30, DT = 1000 / FPS;
const RAD = Math.PI / 180;
const UPPER = 0.33, FORE = 0.29;
/** Picture width / height of these clips (a landscape phone picture). */
export const ASPECT = 16 / 9;
type P = [number, number]; // metres: x forward (head to the right), y up from the floor
export type Legs = 'straight' | 'knees' | 'knees_feet_up';
export type Shape = { legs?: Legs; sag?: number; pike?: number };

/** Push-up body at an elbow angle. sag / pike: the hips this far below / above the straight line (m). */
export function body(elbowDeg: number, o: Shape): Record<string, P> {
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

export type Cam = { turned?: (t: number) => boolean; hide?: RegExp; seed?: number };
/** Side view, landscape picture. `turned`: the torso turned towards the camera (shoulders and hips apart in the picture). */
export function frame(t: number, b: Record<string, P>, cam: Cam, n: () => number): Frame {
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

/** How each rep moves: bottom elbow angle (deg), down-and-up time (s), rest at the top (s). */
export type Tempo = { bottom?: number; secs?: number; rest?: number };

/**
 * 1.5 s at the top, then reps to an 80° elbow (1.6 s each, 0.6 s rest at the top). `shape(k)` per rep; `tempo`
 * changes the depth and speed (defaults as above).
 */
export function set(reps: number, shape: (k: number) => Shape = () => ({}), cam: Cam = {}, tempo: Tempo = {}): Frame[] {
  const n = rng(cam.seed ?? 3);
  const out: Frame[] = [];
  let t = 0;
  const bottom = tempo.bottom ?? 80, secs = tempo.secs ?? 1.6, rest = tempo.rest ?? 0.6;
  const emit = (a: number, s: Shape) => { out.push(frame(t, body(a, s), cam, n)); t += DT; };
  for (let i = 0; i < 45; i++) emit(170, shape(0));
  for (let k = 0; k < reps; k++) {
    const m = Math.round(secs * FPS);
    for (let i = 1; i <= m; i++) emit(170 - ((170 - bottom) * (1 - Math.cos((2 * Math.PI * i) / m))) / 2, shape(k));
    for (let i = 0; i < Math.round(rest * FPS); i++) emit(170, shape(k));
  }
  return out;
}

/** In the push-up position at the top, not moving (a few degrees of wobble), for `secs`. No reps. */
export function holdTop(secs: number, cam: Cam = {}, amp = 4): Frame[] {
  const n = rng(cam.seed ?? 5);
  const out: Frame[] = [];
  for (let i = 0, t = 0; i < Math.round(secs * FPS); i++, t += DT) out.push(frame(t, body(170 - amp - amp * Math.sin((2 * Math.PI * i) / FPS), {}), cam, n));
  return out;
}

// ---- Seen from the FRONT: the same body, head towards the phone, through a simple camera (perspective) ----
/** Half widths across the body (m), from the middle line. */
const HALF: Record<string, number> = { shoulder: 0.19, elbow: 0.3, wrist: 0.25, hip: 0.14, knee: 0.13, ankle: 0.12, heel: 0.12, foot_index: 0.12 };
/** dist: phone to the hands (m), height: phone above the floor (m), both along the floor; hide: parts not seen;
 *  aim: where the horizon is in the picture (0.55 = level; smaller = the phone tilted down, for a high phone). */
export type FrontCam = { dist?: number; height?: number; hide?: RegExp; seed?: number; aim?: number;
  /** Picture width / height (default: landscape ASPECT; a phone held upright is 9/16) and zoom (focal length, picture heights). */
  aspect?: number; zoom?: number;
  /** Parts the pose model only guesses: at this confidence, and moved by [dx, dy] (picture heights). */
  guess?: { part: RegExp; sure: number; by: [number, number] } };

export function frontFrame(t: number, b: Record<string, [number, number, number?]>, cam: FrontCam, n: () => number): Frame {
  const D = cam.dist ?? 2, h = cam.height ?? 0.3, mid = (cam.aspect ?? ASPECT) / 2, zoom = cam.zoom ?? 1;
  const j: Frame['j'] = {};
  for (const [part, [x, y, half]] of Object.entries(b) as [string, [number, number, number?]][]) {
    const z = (D - x) / zoom; // the head is nearest, the feet are furthest
    const g = cam.guess?.part.test(part) ? cam.guess : null;
    for (const side of part === 'nose' ? [0] : [-1, 1]) {
      const name = `${side < 0 ? 'left_' : side > 0 ? 'right_' : ''}${part}` as Joint;
      j[name] = [mid + (side * (half ?? HALF[part] ?? 0)) / z + (g ? side * g.by[0] : 0) + 0.002 * n(), (cam.aim ?? 0.55) + (h - y) / z + (g ? g.by[1] : 0) + 0.002 * n(), 0, g ? g.sure : cam.hide?.test(part) ? 0.2 : 0.95];
    }
  }
  return { t: Math.round(t), j };
}

/** Like set(), facing the camera. `t0`: start time (ms), to put it after another clip. */
export function frontSet(reps: number, shape: (k: number) => Shape = () => ({}), cam: FrontCam = {}, tempo: Tempo = {}, t0 = 0): Frame[] {
  const n = rng(cam.seed ?? 3);
  const out: Frame[] = [];
  let t = t0;
  const bottom = tempo.bottom ?? 80, secs = tempo.secs ?? 1.6, rest = tempo.rest ?? 0.6;
  const emit = (a: number, s: Shape) => { out.push(frontFrame(t, body(a, s), cam, n)); t += DT; };
  for (let i = 0; i < 45; i++) emit(170, shape(0));
  for (let k = 0; k < reps; k++) {
    const m = Math.round(secs * FPS);
    for (let i = 1; i <= m; i++) emit(170 - ((170 - bottom) * (1 - Math.cos((2 * Math.PI * i) / m))) / 2, shape(k));
    for (let i = 0; i < Math.round(rest * FPS); i++) emit(170, shape(k));
  }
  return out;
}

// ---- Seen from the front, but NOT push-ups: standing, crouching, rocking and so on ----
/** Side view (m), plus how far from the middle line when it is not HALF. */
type Body = Record<string, [number, number, number?]>;
const mix = (a: Body, b: Body, k: number): Body =>
  Object.fromEntries(Object.entries(a).map(([p, v]) => [p, [v[0] + (b[p][0] - v[0]) * k, v[1] + (b[p][1] - v[1]) * k, v[2]] as Body[string]]));
const STAND: Body = { shoulder: [-0.6, 1.45], elbow: [-0.6, 1.15], wrist: [-0.55, 0.88], hip: [-0.65, 0.95], knee: [-0.62, 0.5], ankle: [-0.65, 0.08], heel: [-0.7, 0.03], foot_index: [-0.5, 0.02], nose: [-0.5, 1.6] };
const SQUAT: Body = { shoulder: [-0.45, 0.95], elbow: [-0.3, 0.75], wrist: [-0.1, 0.9], hip: [-0.85, 0.45], knee: [-0.4, 0.48], ankle: [-0.65, 0.08], heel: [-0.7, 0.03], foot_index: [-0.5, 0.02], nose: [-0.35, 1.1] };
const CROUCH: Body = { shoulder: [-0.3, 0.7], elbow: [-0.15, 0.4], wrist: [0, 0.05], hip: [-0.8, 0.6], knee: [-0.4, 0.4], ankle: [-0.7, 0.08], heel: [-0.75, 0.05], foot_index: [-0.55, 0.02], nose: [-0.15, 0.75] };
const TOP = body(170, {});
const CHILD: Body = { ...body(170, { legs: 'knees' }), shoulder: [-0.35, 0.3], hip: [-1.1, 0.3], elbow: [-0.2, 0.15], nose: [-0.2, 0.2] };
const COBRA: Body = { ...TOP, hip: [-0.5, 0.12], knee: [-0.95, 0.05] };
/** Sitting on the floor facing the phone, legs folded in front: hands on the knees; and hands on the floor beside the hips. */
const SIT: Body = { shoulder: [-0.5, 0.6], elbow: [-0.4, 0.36], wrist: [-0.15, 0.22], hip: [-0.55, 0.1], knee: [-0.15, 0.15], ankle: [-0.25, 0.05], heel: [-0.27, 0.03], foot_index: [-0.15, 0.03], nose: [-0.4, 0.75] };
const SIT_HANDS: Body = { ...SIT, shoulder: [-0.6, 0.62], elbow: [-0.63, 0.32], wrist: [-0.6, 0.02] };
const SIT_LOW: Body = { ...SIT_HANDS, shoulder: [-0.55, 0.42], elbow: [-0.75, 0.25], hip: [-0.5, 0.08] };
/** Hands on the knees, standing and bent over. */
const KNEE_HANDS: Body = { ...STAND, shoulder: [-0.4, 1.15], elbow: [-0.45, 0.85], wrist: [-0.5, 0.55, 0.15], hip: [-0.8, 0.9], nose: [-0.2, 1.2] };
const KNEE_HANDS_LOW: Body = { ...KNEE_HANDS, shoulder: [-0.25, 0.95], elbow: [-0.35, 0.72], wrist: [-0.42, 0.5], hip: [-0.85, 0.75] };
const between = (a: Body, b: Body, secs: number) => (t: number) => mix(a, b, (1 - Math.cos((2 * Math.PI * t) / secs)) / 2);
const moved = (f: (b: Body, t: number) => void) => (t: number) => { const b = structuredClone(TOP); f(b, t); return b; };
/** What the person does after 2 s at the top of a push-up. No push-up in any of them. */
export const NOT_PUSHUPS: Record<string, (t: number) => Body> = {
  hold: () => TOP,
  wobble: (t) => body(162 + 8 * Math.sin(t * 6), {}),
  stand: () => STAND,
  squats: between(STAND, SQUAT, 2),
  'standing, arms hanging, bouncing': (t) => mix(STAND, SQUAT, 0.12 + 0.12 * Math.sin(t * 6)),
  'hands on the knees, bending': between(KNEE_HANDS, KNEE_HANDS_LOW, 1.8),
  sit: () => SIT,
  'sitting, leaning forward and back': (t) => { const b = structuredClone(SIT); const k = (1 - Math.cos(t * 3)) / 2; b.shoulder[0] += 0.3 * k; b.shoulder[1] -= 0.12 * k; b.nose[0] += 0.35 * k; b.nose[1] -= 0.15 * k; b.elbow[1] -= 0.08 * k; return b; },
  'sitting, dips with the hands on the floor': between(SIT_HANDS, SIT_LOW, 1.8),
  'down and up again': between(STAND, TOP, 4),
  'crouch to plank': between(CROUCH, TOP, 2),
  'stand to crouch': between(STAND, CROUCH, 2),
  'child pose': between(CHILD, TOP, 2.4),
  'hips to the floor': between(COBRA, TOP, 1.6),
  'hips up and down': between(TOP, body(170, { pike: 0.35 }), 1.6),
  'knees down and up': between(TOP, body(170, { legs: 'knees' }), 2),
  'lying on the floor': () => body(50, {}),
  'half way up from the floor': between(body(50, {}), body(125, {}), 2),
  rocking: moved((b, t) => { const d = 0.15 * Math.sin(t * 4); for (const p of ['shoulder', 'hip', 'knee', 'nose', 'elbow']) b[p][0] += d; b.shoulder[1] -= 0.03 * Math.abs(Math.sin(t * 4)); }),
  nodding: moved((b, t) => { b.nose[1] -= 0.15 * Math.sin(t * 5); }),
  'lifting the hands': moved((b, t) => { b.wrist[1] += 0.3 * Math.max(0, Math.sin(t * 4)); }),
};
export function frontMove(name: string, cam: FrontCam = {}, secs = 14, fromTop = true): Frame[] {
  const n = rng(cam.seed ?? 4);
  // `fromTop` false: never in a push-up at all (standing or sitting down in front of the phone).
  return Array.from({ length: secs * FPS }, (_, i) => { const t = i / FPS; return frontFrame(t * 1000, fromTop && t < 2 ? TOP : NOT_PUSHUPS[name](t - 2), cam, n); });
}
/** Camera places for the front view: distance x height, tilted so the body stays in the picture. */
export const FRONT_CAMS: FrontCam[] = [1.2, 2, 3].flatMap((dist) => [0.1, 0.3, 0.6, 1].map((height) => ({ dist, height, aim: 0.5 - ((height - 0.3) / dist) * 0.8 })));
/** An upright phone's selfie camera (about 60 degrees high) near the user: 1.5 m, 1 m and 0.85 m away, on the floor or on a box. */
export const PHONE_CAMS: FrontCam[] = [1.5, 1, 0.85].flatMap((dist) => [0.1, 0.3, 0.5].map((height) => ({ dist, height, aspect: 9 / 16, zoom: 0.72, aim: 0.6 - ((height - 0.3) / dist) * 0.5 })));

/** What a real phone's pose model does near the bottom of a push-up (the shoulders low in the picture). */
export const BOTTOM_FAULTS = ['wrists noisy', 'wrists lost', 'wrists out of the picture', 'hands read elsewhere', 'hips read like sitting'] as const;
export function atBottom(frames: readonly Frame[], ...faults: (typeof BOTTOM_FAULTS)[number][]): Frame[] {
  const n = rng(9), ys = frames.map((f) => f.j.left_shoulder![1]), from = ys[0] + 0.4 * (Math.max(...ys) - ys[0]);
  return frames.map((f) => {
    if (f.j.left_shoulder![1] <= from) return f;
    const j = structuredClone(f.j), sw = Math.abs(j.left_shoulder![0] - j.right_shoulder![0]), low = j.left_wrist![1];
    for (const w of ['left_wrist', 'right_wrist'] as const) {
      const [x, y, z, sure] = j[w]!;
      if (faults.includes('wrists noisy')) j[w] = [x + 0.2 * sw * n(), y + 0.2 * sw * n(), z, sure];
      if (faults.includes('wrists lost')) j[w] = [x, y, z, 0.1];
      if (faults.includes('wrists out of the picture')) j[w] = [x, 1.2, z, sure];
      if (faults.includes('hands read elsewhere')) j[w] = [x + 0.5 * sw, y, z, sure];
    }
    if (faults.includes('hips read like sitting')) {
      for (const h of ['left_hip', 'right_hip'] as const) j[h] = [j[h]![0], low + 0.2 * sw, 0, 0.9];
      for (const k of Object.keys(j) as Joint[]) if (/knee|ankle|heel|foot/.test(k)) j[k] = [j[k]![0], j[k]![1], 0, 0.1];
    }
    return { t: f.t, j };
  });
}
