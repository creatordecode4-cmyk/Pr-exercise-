// SYNTHETIC 3D lunges (#33): a stick body in metres (x across, y up, z = the way the person faces), filmed through a
// camera with cycle-cam's shoot() (picture points + hip-centred world points, like MediaPipe). Not recordings.
//
// One lunge: one foot steps out (forward lunge: in front; reverse: behind), both knees bend until the rear knee is
// near the floor, then the person stands back up and brings the feet together. Walking lunges: the rear foot comes
// forward to the front foot, so the person travels about one stride per rep. Legs alternate.
// Kinematics: two-link legs (thigh 0.45, shin 0.45), knees bend forward, the rear foot on its toes, hip height
// = what both legs can reach (the lower of the two), torso upright.
import type { Frame, Joint } from '../types.ts';
import { shoot, type CamPose, type Shot } from './cycle-cam.ts';

const FPS = 30, DT = 1000 / FPS;
const THIGH = 0.45, SHIN = 0.45, ANKLE_Y = 0.08, HALF_HIP = 0.12;
type P3 = [number, number, number];
type Body = Partial<Record<Joint, P3>>;

/** Standing hip height (m). */
export const STAND_HIP = ANKLE_Y + THIGH + SHIN; // 0.98

/** Knee point of a two-link leg from hip to ankle, bending toward +z (forward). */
function knee(h: P3, a: P3): P3 {
  const dx = a[1] - h[1], dz = a[2] - h[2]; // in the y-z plane (sideways offset is small)
  const d = Math.min(THIGH + SHIN - 1e-6, Math.hypot(dx, dz));
  // Equal links: the knee sits on the perpendicular bisector, toward +z.
  const mY = (h[1] + a[1]) / 2, mZ = (h[2] + a[2]) / 2;
  const off = Math.sqrt(Math.max(0, THIGH * THIGH - (d / 2) ** 2));
  let pY = -dz / d, pZ = dx / d; // perpendicular in (y, z)
  if (pZ < 0) { pY = -pY; pZ = -pZ; }
  return [(h[0] + a[0]) / 2, mY + off * pY, mZ + off * pZ];
}

/**
 * Body at depth u (0 standing, 1 bottom) of a lunge with the front foot at zf and the rear foot at zr (metres along the
 * facing direction), `lead` = the leg in front. Hip over the middle of the feet, slightly toward the front foot.
 */
export function lungeBody(u: number, zf: number, zr: number, lead: 'left' | 'right', depth: number): Body {
  const zc = zf * 0.55 + zr * 0.45;
  // Hip height: from standing down to `depth`, but never more than the legs reach.
  const reach = (z: number, ay: number) => Math.sqrt(Math.max(0, (THIGH + SHIN - 0.002) ** 2 - (z - zc) ** 2)) + ay;
  const rearAnkleY = ANKLE_Y + 0.07 * Math.min(1, Math.abs(zf - zr) / 0.4); // rear heel up: on the toes
  const want = STAND_HIP - (STAND_HIP - depth) * u;
  const hipY = Math.min(want, reach(zf, ANKLE_Y), reach(zr, rearAnkleY));
  const b: Body = {};
  const sides: ['left' | 'right', number][] = [['left', 1], ['right', -1]];
  for (const [s, z] of sides) {
    const front = s === lead;
    const hip: P3 = [HALF_HIP * z, hipY, zc];
    const ank: P3 = [HALF_HIP * z, front ? ANKLE_Y : rearAnkleY, front ? zf : zr];
    b[`${s}_hip`] = hip;
    b[`${s}_ankle`] = ank;
    b[`${s}_knee`] = knee(hip, ank);
    b[`${s}_heel`] = [ank[0], ank[1] - 0.05 + (front ? 0 : 0.05), ank[2] - 0.06];
    b[`${s}_foot_index`] = [ank[0], ANKLE_Y - 0.06, ank[2] + 0.14];
    const sh: P3 = [0.19 * z, hipY + 0.5, zc + 0.02];
    b[`${s}_shoulder`] = sh;
    b[`${s}_elbow`] = [0.21 * z, sh[1] - 0.3, zc + 0.03];
    b[`${s}_wrist`] = [0.22 * z, sh[1] - 0.58, zc + 0.06];
  }
  b.nose = [0, hipY + 0.74, zc + 0.11];
  return b;
}

export type LungeKind = 'forward' | 'reverse' | 'walking' | 'split';

/** Cameras for lunges (body faces +z, centred at x = 0, z = 0). */
export const LUNGE_CAMS: Record<'side' | 'front' | 'angle45' | 'sideFar', CamPose> = {
  side: { pos: [2.6, 0.9, 0], at: [0, 0.8, 0], vfov: 69, aspect: 9 / 16 },
  front: { pos: [0, 0.9, 2.8], at: [0, 0.8, 0], vfov: 69, aspect: 9 / 16 },
  angle45: { pos: [2.0, 0.9, 2.0], at: [0, 0.8, 0], vfov: 69, aspect: 9 / 16 },
  // Walking lunges: further away, phone on its side (landscape) so the walk fits.
  sideFar: { pos: [4.5, 0.9, 0], at: [0, 0.8, 0], vfov: 50, aspect: 16 / 9 },
};

export type LungePlan = {
  kind: LungeKind;
  reps: number;
  /** Hip height at the bottom (m). 0.53 = rear knee near the floor (knees ~90°). */
  depth?: number;
  /** Step length (m). */
  stride?: number;
  /** Seconds down + up per rep. */
  secs?: number;
  /** Seconds standing between reps. */
  rest?: number;
  /** Seconds standing at the start. */
  stand?: number;
  /** Seconds with no detection, after this many reps (person lost and back). */
  lostAfter?: number;
  lostSecs?: number;
  /** Seconds held still at the bottom of each rep. */
  bottomHold?: number;
  /** Walking: shift the start of the walk along the facing direction (m). */
  walkFrom?: number;
};

/** The body turned to face `dir` (+1 = +z, -1 = -z: turned around) about the point z = pivot. */
function place(b: Body, base: number, dir: number): Body {
  const out: Body = {};
  for (const [k, p] of Object.entries(b) as [Joint, P3][]) out[k] = [dir * p[0], p[1], base + dir * (p[2] - base)];
  return out;
}

/**
 * Frames for a plan through a camera. Forward / reverse / split: in place, the lunge centred on the camera. Walking:
 * half the reps going one way, a turn, the other half coming back (so the walk stays in the picture).
 */
export function lungeSet(plan: LungePlan, shot: Shot): Frame[] {
  const { kind, reps } = plan;
  const depth = plan.depth ?? 0.53, S = plan.stride ?? (kind === 'walking' ? 0.8 : 0.85), secs = plan.secs ?? 2.0;
  const n = (() => {
    let s = (shot.seed ?? 1) >>> 0;
    const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
  })();
  const out: Frame[] = [];
  let t = 0;
  const half = Math.ceil(reps / 2);
  // Where the standing feet are: centred so that the lunge (or the whole walk) sits in the middle of the picture.
  let base = kind === 'walking' ? -(S * half) / 2 + (plan.walkFrom ?? 0) : kind === 'forward' ? -S / 2 : kind === 'reverse' ? S / 2 : S / 2;
  let dir = 1, pivot = 0;
  const emit = (b: Body | null) => { out.push(b ? shoot(t, place(b, pivot, dir) as never, shot, n) : { t: Math.round(t), j: {} }); t += DT; };
  const frames = (s: number) => Math.max(1, Math.round(s * FPS));
  const stand = () => lungeBody(0, base, base, 'left', depth);
  for (let k = 0; k < frames(plan.stand ?? 1.5); k++) emit(stand());
  for (let r = 0; r < reps; r++) {
    const lead: 'left' | 'right' = r % 2 === 0 ? 'left' : 'right';
    const m = frames(secs), step = frames(0.35);
    // Feet: forward / walking step out in front, reverse steps back, split squat stays split.
    const zf = kind === 'reverse' || kind === 'split' ? base : base + S;
    const zr = kind === 'reverse' || kind === 'split' ? base - S : base;
    for (let k = 1; k <= step && kind !== 'split'; k++) {
      const v = k / step;
      const f = kind === 'reverse' ? base : base + S * v, rr = kind === 'reverse' ? base - S * v : base;
      emit(lungeBody(0.05 * v, f, rr, lead, depth));
    }
    for (let k = 1; k <= m; k++) {
      emit(lungeBody(0.05 + 0.95 * (1 - Math.cos((2 * Math.PI * k) / m)) / 2, zf, zr, lead, depth));
      if (plan.bottomHold && k === Math.round(m / 2)) for (let h = 0; h < frames(plan.bottomHold); h++) emit(lungeBody(1, zf, zr, lead, depth));
    }
    for (let k = 1; k <= step && kind !== 'split'; k++) {
      const v = k / step;
      // Walking: the rear foot comes forward to the front foot. Others: the stepping foot comes back.
      const f = kind === 'walking' ? zf : kind === 'reverse' ? base : zf - S * v;
      const rr = kind === 'walking' || kind === 'reverse' ? zr + S * v : base;
      emit(lungeBody(0.05 * (1 - v), f, rr, lead, depth));
    }
    if (kind === 'walking') base += S;
    const rest = kind === 'split' ? () => lungeBody(0.05, zf, zr, lead, depth) : stand;
    for (let k = 0; k < frames(plan.rest ?? 0.6); k++) emit(rest());
    if (plan.lostAfter !== undefined && r + 1 === plan.lostAfter) for (let k = 0; k < frames(plan.lostSecs ?? 1); k++) emit(null);
    if (kind === 'walking' && r + 1 === half && r + 1 < reps) {
      // Turn around on the spot (1 s): the body faces the other way.
      const m2 = frames(1);
      for (let k = 1; k <= m2; k++) {
        const a = (Math.PI * k) / m2, b = stand();
        const o: Body = {};
        for (const [jn, p] of Object.entries(b) as [Joint, P3][]) { const x = p[0], z = p[2] - base; o[jn] = [x * Math.cos(a) + z * Math.sin(a), p[1], base - x * Math.sin(a) + z * Math.cos(a)]; }
        emit(o);
      }
      // From here the body's own +z is the camera's -z (turned about where it stands): the walk comes back.
      dir = -dir;
      pivot = base;
    }
  }
  for (let k = 0; k < frames(1); k++) emit(stand());
  return out;
}

/** Someone walking across in front of the phone (no lunge): a normal gait, hips dip ~3 cm per step. */
export function walkPast(secs: number, shot: Shot): Frame[] {
  const out: Frame[] = [];
  const n = (() => { let s = 99; return () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 3.4; }; })();
  const m = Math.round(secs * FPS);
  for (let k = 0; k < m; k++) {
    const u = k / m, z = -2 + 4 * u, ph = Math.sin(2 * Math.PI * 1.8 * u * secs);
    const b = lungeBody(0.06 * Math.abs(ph), z + 0.25 * ph, z - 0.25 * ph, 'left', 0.9);
    out.push(shoot(k * DT, b as never, shot, n));
  }
  return out;
}
