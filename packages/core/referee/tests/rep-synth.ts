// SYNTHETIC rep scenarios for the angle-counter exercises (push-up family, squat, lunge): a 2D stick body with adult
// proportions (metres), mapped into the picture (y down) with a little noise, 30 fps. Not recordings.
// Scenarios: N clean reps; starting right after getting into position; fast back-to-back reps without a pause at
// the top; shallow-but-valid reps; reps that never quite reach the lockout angle; and no-exercise phantoms (walking
// in front, a tiny wobble, getting into position). Used by tests/counting.test.ts and tests/counting-report.ts.
import type { Frame, Joint } from '../types.ts';

export const FPS = 30;
const DT = 1000 / FPS, RAD = Math.PI / 180;
const UPPER = 0.33, FORE = 0.29, TORSO = 0.5, THIGH = 0.45, SHIN = 0.45;
type P = [number, number]; // metres: x forward, y UP from the floor
export type Body = Partial<Record<Joint, P>>;

/** Seeded noise (mulberry32 + Box-Muller): same numbers every run. */
export function rng(seed: number) {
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

const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const along = (a: P, b: P, k: number): P => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

function bothSides(one: Record<string, P>): Body {
  const out: Body = {};
  for (const [k, v] of Object.entries(one)) {
    if (k === 'nose') out.nose = v;
    else { out[`left_${k}` as Joint] = v; out[`right_${k}` as Joint] = v; }
  }
  return out;
}

/** Push-up, side view, head to the right. `knees`: on the knees (knee push-up). `hands`: hands raised (m). */
export function pushBody(elbowDeg: number, o: { knees?: boolean; hands?: number } = {}): Body {
  const h = o.hands ?? 0;
  const d = Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(elbowDeg * RAD));
  const W: P = [0, h], S: P = [0, h + d];
  const alpha = Math.acos((FORE ** 2 + d * d - UPPER ** 2) / (2 * FORE * d));
  const dir = Math.PI / 2 + alpha;
  const E: P = [W[0] + FORE * Math.cos(dir), W[1] + FORE * Math.sin(dir)];
  let H: P, K: P, A: P;
  if (o.knees) {
    const kx = S[0] - Math.sqrt(0.95 ** 2 - (S[1] - 0.05) ** 2);
    K = [kx, 0.05]; H = along(S, K, TORSO / 0.95); A = add(K, [-0.4, 0.02]);
  } else {
    const ax = S[0] - Math.sqrt(1.4 ** 2 - (S[1] - 0.08) ** 2);
    A = [ax, 0.08]; H = along(S, A, TORSO / 1.4); K = along(S, A, 0.95 / 1.4);
  }
  return bothSides({ shoulder: S, elbow: E, wrist: W, hip: H, knee: K, ankle: A, heel: add(A, [0.02, 0.04]), foot_index: add(A, [-0.03, -0.06]), nose: add(S, [0.2, -0.04]) });
}

/** Squat (or the knee bend of a lunge), side view. Shin takes 30% of the bend, the torso leans with the thigh. */
export function squatBody(kneeDeg: number, x0 = 0): Body {
  const bend = 180 - kneeDeg, shin = 0.3 * bend * RAD, thigh = 0.7 * bend * RAD;
  const A: P = [x0, 0.08];
  const K: P = [A[0] + SHIN * Math.sin(shin), A[1] + SHIN * Math.cos(shin)];
  const H: P = [K[0] - THIGH * Math.sin(thigh), K[1] + THIGH * Math.cos(thigh)];
  const beta = (5 + 0.45 * 0.7 * bend) * RAD;
  const S: P = [H[0] + TORSO * Math.sin(beta), H[1] + TORSO * Math.cos(beta)];
  const W = add(S, [0.6, -0.05]);
  return bothSides({ shoulder: S, elbow: along(S, W, 0.5), wrist: W, hip: H, knee: K, ankle: A, heel: add(A, [-0.05, -0.06]), foot_index: add(A, [0.15, -0.06]), nose: add(S, [0.08, 0.2]) });
}

/**
 * Lunge, side view (#33: before this the lunge used the squat body, with no stride). `kneeDeg` = the front knee at
 * this point of the rep (178 standing, ~88 at the bottom): the feet step apart (front foot forward, rear foot back on
 * its toes) as the hips come down from 0.98 m to 0.53 m; two-link legs, knees bending forward, torso upright.
 */
export function lungeBody(kneeDeg: number, x0 = 0): Body {
  const u = Math.max(0, Math.min(1.1, (178 - kneeDeg) / 90));
  const S = 0.85 * Math.min(1, u / 0.15); // stride: the step comes first, then the hips go down
  const fA: P = [x0 + 0.55 * S, 0.08], rA: P = [x0 - 0.45 * S, 0.08 + 0.07 * Math.min(1, S / 0.4)];
  const reach = (a: P) => Math.sqrt(Math.max(0, (THIGH + SHIN - 0.002) ** 2 - (a[0] - x0) ** 2)) + a[1];
  const H: P = [x0, Math.min(0.98 - 0.45 * Math.min(1, u), reach(fA), reach(rA))];
  const knee = (a: P): P => {
    const dx = a[0] - H[0], dy = a[1] - H[1], d = Math.min(THIGH + SHIN - 1e-6, Math.hypot(dx, dy));
    const off = Math.sqrt(Math.max(0, THIGH * THIGH - (d / 2) ** 2));
    let px = -dy / d, py = dx / d;
    if (px < 0) { px = -px; py = -py; } // knees bend forward (+x)
    return [(H[0] + a[0]) / 2 + off * px, (H[1] + a[1]) / 2 + off * py];
  };
  const S2 = add(H, [0.02, TORSO]), W = add(S2, [0.04, -(UPPER + FORE)]);
  const legs = (a: P, front: boolean) => ({ knee: knee(a), ankle: a, heel: add(a, [-0.05, front ? -0.06 : -0.01]), foot_index: add(a, [0.15, -0.06]) });
  const fl = legs(fA, true), rl = legs(rA, false);
  const out: Body = { nose: add(S2, [0.08, 0.2]) };
  for (const s of ['left', 'right'] as const) {
    const l = s === 'left' ? fl : rl;
    out[`${s}_shoulder`] = S2; out[`${s}_elbow`] = along(S2, W, 0.5); out[`${s}_wrist`] = W; out[`${s}_hip`] = H;
    out[`${s}_knee`] = l.knee; out[`${s}_ankle`] = l.ankle; out[`${s}_heel`] = l.heel; out[`${s}_foot_index`] = l.foot_index;
  }
  return out;
}

/** Standing with the arms down by the sides, side view (walking in, before getting down for push-ups). */
export function standBody(x0 = 0, swing = 0): Body {
  const A: P = [x0, 0.08], K = add(A, [0, SHIN]), H = add(K, [0, THIGH]), S = add(H, [0, TORSO]);
  const E = add(S, [0.08 * swing, -UPPER]), W = add(E, [0.1 * swing, -FORE]);
  return bothSides({ shoulder: S, elbow: E, wrist: W, hip: H, knee: K, ankle: A, heel: add(A, [-0.05, -0.06]), foot_index: add(A, [0.15, -0.06]), nose: add(S, [0.08, 0.2]) });
}

function lerpBody(a: Body, b: Body, u: number): Body {
  const out: Body = {};
  for (const k of Object.keys(a) as Joint[]) { const p = a[k]!, q = b[k] ?? p; out[k] = [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]; }
  return out;
}

export type Kind = 'push' | 'knee_push' | 'raised_push' | 'squat' | 'lunge';
/** The body for an angle of this kind at the top / at an angle. */
export function bodyOf(kind: Kind, a: number): Body {
  return kind === 'lunge' ? lungeBody(a) : kind === 'squat' ? squatBody(a) : pushBody(a, { knees: kind === 'knee_push', hands: kind === 'raised_push' ? 0.45 : 0 });
}
export const TOP: Record<Kind, number> = { push: 170, knee_push: 170, raised_push: 170, squat: 178, lunge: 178 };

/** One step of a scenario: what the body does for `secs`. */
export type Seg =
  | { hold: number; angle?: number } // hold still at an angle (default: the top)
  | { reps: number[]; secs?: number; rest?: number; top?: number } // reps to these bottoms, each `secs` long, `rest` at the top
  | { getIn: number } // standing -> into the start position (push-ups) / walking in and stopping (squats)
  | { walk: number } // someone walking across in front of the phone
  | { wobble: number; amp?: number }; // in the start position, the angle wobbling a few degrees

/** Frames for a scenario. `cam.legs` hidden = leg points below the detector limit. */
export function scenario(kind: Kind, segs: Seg[], cam: { seed?: number; legs?: 'seen' | 'hidden'; noise?: number; fps?: number } = {}): Frame[] {
  const n = rng(cam.seed ?? 1);
  const noise = cam.noise ?? 0.002;
  const out: Frame[] = [];
  let t = 0;
  const top = TOP[kind];
  const standing = kind === 'squat' || kind === 'lunge';
  const emit = (b: Body) => {
    const j: Frame['j'] = {};
    for (const [name, [x, y]] of Object.entries(b) as [Joint, P][]) {
      const leg = /knee|ankle|heel|foot/.test(name);
      const vis = leg && cam.legs === 'hidden' ? 0.2 : 0.95;
      j[name] = [0.8 + 0.36 * x + noise * n(), (standing ? 0.95 : 0.8) - 0.36 * y + noise * n(), 0, vis];
    }
    // A slower phone: only the frames that fall on its own frame clock are delivered.
    if (!cam.fps || Math.floor((t * cam.fps) / 1000) !== Math.floor(((t - DT) * cam.fps) / 1000) || t === 0) out.push({ t: Math.round(t), j });
    t += DT;
  };
  const frames = (secs: number) => Math.max(1, Math.round(secs * FPS));
  for (const s of segs) {
    if ('hold' in s) for (let k = 0; k < frames(s.hold); k++) emit(bodyOf(kind, s.angle ?? top));
    else if ('reps' in s) {
      const tp = s.top ?? top;
      for (const b of s.reps) {
        const m = frames(s.secs ?? 1.6);
        for (let k = 1; k <= m; k++) emit(bodyOf(kind, tp - ((tp - b) * (1 - Math.cos((2 * Math.PI * k) / m))) / 2));
        for (let k = 0; k < frames(s.rest ?? 0.6) && (s.rest ?? 0.6) > 0; k++) emit(bodyOf(kind, tp));
      }
    } else if ('getIn' in s) {
      const m = frames(s.getIn);
      if (standing) {
        // walk in from the left and stop where the reps happen
        for (let k = 1; k <= m; k++) { const u = k / m; emit(kind === 'lunge' ? lungeBody(top, -1.2 * (1 - u)) : squatBody(top, -1.2 * (1 - u))); }
      } else {
        const a = standBody(-0.2), b = bodyOf(kind, top);
        for (let k = 1; k <= m; k++) emit(lerpBody(a, b, k / m));
      }
    } else if ('walk' in s) {
      const m = frames(s.walk);
      for (let k = 0; k < m; k++) { const u = k / m; emit(standBody(-1.5 + 3 * u, Math.sin(2 * Math.PI * 1.8 * u * s.walk))); }
    } else {
      const m = frames(s.wobble), amp = s.amp ?? 6;
      for (let k = 0; k < m; k++) emit(bodyOf(kind, top - amp - amp * Math.sin((2 * Math.PI * 2 * k) / FPS)));
    }
  }
  return out;
}
