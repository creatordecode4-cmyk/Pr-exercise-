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
/** dist: phone to the hands (m), height: phone above the floor (m), both along the floor; hide: parts not seen. */
export type FrontCam = { dist?: number; height?: number; hide?: RegExp; seed?: number };

export function frontFrame(t: number, b: Record<string, P>, cam: FrontCam, n: () => number): Frame {
  const D = cam.dist ?? 2, h = cam.height ?? 0.3;
  const j: Frame['j'] = {};
  for (const [part, [x, y]] of Object.entries(b)) {
    const z = D - x; // the head is nearest, the feet are furthest
    for (const side of part === 'nose' ? [0] : [-1, 1]) {
      const name = `${side < 0 ? 'left_' : side > 0 ? 'right_' : ''}${part}` as Joint;
      j[name] = [ASPECT / 2 + (side * (HALF[part] ?? 0)) / z + 0.002 * n(), 0.55 + (h - y) / z + 0.002 * n(), 0, cam.hide?.test(part) ? 0.2 : 0.95];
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
