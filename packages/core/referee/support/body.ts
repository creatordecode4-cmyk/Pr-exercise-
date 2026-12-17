// Shared body maths for the support checks: which joints to trust, hidden legs worked out from the hip, and the
// few body angles every check reads. Pure, no state except the leg model (one per set).
import { angle, bestChain, dist, FACING_LIMIT, facingRatio, hipLineOffset } from '../geometry.ts';
import type { Joint, Measure, PoseView, SidePart, TrackedMeasure, Vec } from '../types.ts';
import { SUPPORT } from './config.ts';

const DEG = 180 / Math.PI;
const SIDE_PARTS: readonly SidePart[] = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];
const partOf = (j: Joint) => j.replace(/^(left|right)_/, '') as SidePart;

/**
 * The same view, but the inferable parts (legs) count as hidden unless seen at TRUST_CONF. Loose trousers give leg
 * points that sit in the wrong place with middling confidence; a rule must never be judged on those.
 */
export function trustedView(p: PoseView, inferable: readonly SidePart[]): PoseView {
  const hidden = (j: Joint) => inferable.includes(partOf(j)) && p.vis(j) < SUPPORT.TRUST_CONF;
  const get = (j: Joint) => (hidden(j) ? null : p.get(j));
  const score = (s: 'left' | 'right') => SIDE_PARTS.reduce((sum, part) => sum + p.vis(`${s}_${part}`), 0);
  return {
    get,
    side: (part) => get(`${score('left') >= score('right') ? 'left' : 'right'}_${part}`),
    vis: p.vis,
    world: (j) => (hidden(j) ? null : p.world(j)),
  };
}

/** Inferable parts hidden right now: neither side seen at TRUST_CONF. */
export const hiddenParts = (p: PoseView, inferable: readonly SidePart[]) =>
  inferable.filter((part) => Math.max(p.vis(`left_${part}`), p.vis(`right_${part}`)) < SUPPORT.TRUST_CONF);

/** Side-on enough that a 2D picture angle means something (null ratio: far shoulder hidden, itself side-on). */
export function sideOn(p: PoseView): boolean {
  const r = facingRatio(p);
  return r === null || r < FACING_LIMIT;
}

/**
 * Points of one body side for a check: 3D world points when all of them have one (any camera angle), else 2D
 * picture points, but only side-on unless `anyView` (vertical picture motion is fine from any side).
 */
export function sidePoints(p: PoseView, parts: readonly SidePart[], anyView = false): { side: 'left' | 'right'; pts: Vec[]; world: boolean } | null {
  const chain = bestChain(p, parts);
  if (!chain) return null;
  const w = parts.map((part) => p.world(`${chain.side}_${part}`));
  if (w.every((x) => x !== null)) return { side: chain.side, pts: w as Vec[], world: true };
  return anyView || sideOn(p) ? { side: chain.side, pts: chain.pts, world: false } : null;
}

/** Horizontal distance (x, and z in 3D) and drop (y down) from a to b. */
const flat = (a: Vec, b: Vec, world: boolean) => [world ? Math.hypot(b[0] - a[0], b[2] - a[2]) : Math.abs(b[0] - a[0]), b[1] - a[1]] as const;

/** Torso (shoulder to hip) angle below horizontal, degrees. Positive = hip lower than the shoulders. */
export const torsoDrop: Measure = (p) => {
  const sp = sidePoints(p, ['shoulder', 'hip']);
  if (!sp) return null;
  const [run, drop] = flat(sp.pts[0], sp.pts[1], sp.world);
  return Math.atan2(drop, run) * DEG;
};

/** Torso tilt from vertical, degrees (standing checks). 2D from any side: forward lean only shows side-on. */
export const torsoTilt: Measure = (p) => {
  const sp = sidePoints(p, ['shoulder', 'hip'], true);
  if (!sp) return null;
  const [run, drop] = flat(sp.pts[0], sp.pts[1], sp.world);
  return Math.atan2(run, Math.abs(drop)) * DEG;
};

/**
 * torsoTilt with the camera's pitch (degrees up from level, e.g. the phone's motion sensor) taken out of the 3D points:
 * a phone tilted up sees an upright body leaning back by the pitch in its own axes (y down, z away). null pitch = torsoTilt.
 */
export function torsoTiltLevel(p: PoseView, pitchDeg: number | null): number | null {
  if (pitchDeg === null) return torsoTilt(p);
  const sp = sidePoints(p, ['shoulder', 'hip'], true);
  if (!sp) return null;
  if (!sp.world) return torsoTilt(p);
  const th = (pitchDeg * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
  const lv = (v: Vec): Vec => [v[0], v[1] * c - (v[2] ?? 0) * s, v[1] * s + (v[2] ?? 0) * c];
  const [run, drop] = flat(lv(sp.pts[0]), lv(sp.pts[1]), true);
  return Math.atan2(run, Math.abs(drop)) * DEG;
}

/** Floor height (y) under the hands: the lowest seen wrist or elbow (forearm plank), in the given space. */
export function floorY(p: PoseView, world: boolean): number | null {
  const ys: number[] = [];
  for (const j of ['left_wrist', 'right_wrist', 'left_elbow', 'right_elbow'] as const) {
    const v = world ? p.world(j) : p.get(j);
    if (v) ys.push(v[1]);
  }
  return ys.length ? Math.max(...ys) : null;
}

/**
 * Hip off the shoulder-ankle line with the ankle HIDDEN: the ankle is placed on the floor (the hands' level), one
 * body length (BODY_PER_TORSO torsos) from the shoulder, on the hip's side. Scaled by INFERRED_WEIGHT.
 * Positive = sagging. Side-on in 2D, or any side with 3D world points.
 */
export const inferredHipOffset: Measure = (p) => {
  const sp = sidePoints(p, ['shoulder', 'hip']);
  if (!sp) return null;
  const floor = floorY(p, sp.world);
  if (floor === null) return null;
  const [s3, h3] = sp.pts;
  const [run, drop] = flat(s3, h3, sp.world);
  const T = Math.hypot(run, drop);
  if (T <= 0 || Math.abs(Math.atan2(drop, run) * DEG) > SUPPORT.PUSHUP.MAX_TORSO_DEG) return null;
  // Work in the body's vertical plane: u = horizontal distance from the shoulder toward the hip, y = down.
  const s: Vec = [0, s3[1], 0], h: Vec = [run, h3[1], 0];
  const ankleY = floor - SUPPORT.PUSHUP.ANKLE_ABOVE_FLOOR * T;
  const L = SUPPORT.PUSHUP.BODY_PER_TORSO * T, dy = ankleY - s[1];
  if (L * L <= dy * dy) return null;
  const v = hipLineOffset(s, h, [Math.sqrt(L * L - dy * dy), ankleY, 0]);
  return Number.isNaN(v) ? null : v * SUPPORT.INFERRED_WEIGHT;
};

/** A body-line measure that uses the seen legs when it can, else the hip-only estimate above. */
export const withInferredLine = (seen: Measure): Measure => (p) => {
  const v = seen(p);
  if (v !== null && !Number.isNaN(v)) return v;
  const inf = inferredHipOffset(p);
  // Legs not seen: a warning at most, never a rejected rep (config: INFERRED_LINE_CAP).
  return inf === null ? null : Math.max(-SUPPORT.INFERRED_LINE_CAP, Math.min(SUPPORT.INFERRED_LINE_CAP, inf));
};

/**
 * Legs for standing exercises (squat), one per set. The knee angle comes from, in order:
 *  - 3D world hip-knee-ankle (any camera angle);
 *  - the 2D angle, side-on, when knee and ankle are trusted (and then it learns the standing hip height);
 *  - the hip alone: how far it dropped below its standing height (picture y, any camera angle), as a share of the
 *    standing hip height above the ankle (learned, or HIP_HEIGHT_PER_TORSO torsos). Thigh and shin are taken as
 *    equal and leaning the same amount, so hip height = standing height x sin(knee / 2).
 * `depth` replaces "hips below knees" the same way (positive = hip below knee level).
 */
export function createLegModel() {
  const tops: number[] = [];
  let perTorso: number | null = null; // learned standing hip height above the ankle, per torso length
  let lastShare: number | null = null; // hip height / standing hip height, when the knee angle was inferred
  const L = SUPPORT.LEGS;

  const kneeAngle = ((p) => {
    lastShare = null;
    const ch = bestChain(p, ['shoulder', 'hip']);
    if (!ch) return null;
    const [s, h] = ch.pts;
    const T = dist(s, h);
    tops.push(h[1]);
    if (tops.length > L.TOP_FRAMES) tops.shift();
    const top = Math.min(...tops); // y is down: the highest the hip was lately = standing

    const w = sidePoints(p, ['hip', 'knee', 'ankle']);
    if (w) {
      const [hh, kk, aa] = w.pts;
      if (!w.world && h[1] - top < 0.05 * T && T > 0) perTorso = (aa[1] - hh[1]) / T;
      const a = angle(hh, kk, aa);
      if (!Number.isNaN(a)) { kneeAngle.inferred = false; return a; }
    }
    if (T <= 0) return null;
    const h0 = (perTorso ?? L.HIP_HEIGHT_PER_TORSO) * T;
    const share = Math.max(0, Math.min(1, (h0 - (h[1] - top)) / h0));
    lastShare = share;
    kneeAngle.inferred = true;
    const k = share * Math.sin((L.KNEE_STANDING * Math.PI) / 360);
    return 2 * Math.asin(Math.min(1, k)) * DEG;
  }) as TrackedMeasure;
  kneeAngle.inferred = false;

  /** Hip height vs knee height, per thigh length: positive = hip below the knee. Call after kneeAngle. */
  const depth: Measure = (p) => {
    const h = p.side('hip'), k = p.side('knee');
    if (h && k && sideOn(p)) return (h[1] - k[1]) / dist(h, k);
    return lastShare === null ? null : 2 * (L.KNEE_HEIGHT_SHARE - lastShare);
  };

  return { kneeAngle, depth };
}
