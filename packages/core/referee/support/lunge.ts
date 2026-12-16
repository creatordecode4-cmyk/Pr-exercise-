// Lunges (#33, real feedback: "lunges are not counted"). The old counter took the more bent knee in the picture: from
// the side the legs cross and swap during the step, so every step out / step in looked like a half rep ("Not locked
// out", "Go lower"), and walking lunges were cut off by the walking check. One model per set turns each frame into
// one "lunge angle" for the rep counter (180 standing, 90 = a full lunge), from how far the hips came down towards the
// floor, measured along the body's own axis:
//
//   3D world points   hip height above the lower ankle (metres) along the standing torso axis      any view
//   2D picture        the same in the picture, per standing torso length                             any view
//   no ankle seen     the hips' drop in the picture against standing, per torso (estimated)           tip
//
// Both are against a STANDING BASELINE (upright, hips at their highest, refreshed between reps) and are measured from
// the person's own feet, so a walking lunge (the whole body moving across the picture) does not move the signal.
// Also per frame: stride (feet apart along the way the person faces, per standing hip height), front and rear knee
// angles (the front leg is the one whose knee is higher), and which leg is in front.
// Thresholds: config.ts SUPPORT.LUNGE. Synthetic data only (tests/lunge-cam.ts); check with real recordings.
import { angle, dist } from '../geometry.ts';
import type { AngleSource, BodyView, PoseView, TrackedMeasure, Vec } from '../types.ts';
import { sideOn, torsoTilt } from './body.ts';
import { SUPPORT } from './config.ts';

const L = () => SUPPORT.LUNGE;
type Side = 'left' | 'right';
const SIDES: readonly Side[] = ['left', 'right'];

const mid = (a: Vec | null, b: Vec | null): Vec | null =>
  a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ((a[2] ?? 0) + (b[2] ?? 0)) / 2] : a ?? b;
const sub = (a: Vec, b: Vec): [number, number, number] => [a[0] - b[0], a[1] - b[1], (a[2] ?? 0) - (b[2] ?? 0)];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + (a[2] ?? 0) * (b[2] ?? 0);
const unit = (a: [number, number, number]): [number, number, number] | null => {
  const l = Math.hypot(...a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : null;
};
const median = (xs: readonly number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** One frame's numbers. Heights are along the body axis (hip towards the feet), null = not measurable. */
type Reading = {
  /** World: hip height above the lower ankle (m); axis = hips minus shoulders (world). */
  h3: number | null; axis3: [number, number, number] | null;
  /** Picture: hip height above the lower ankle, in picture units; T = torso length in the picture. */
  h2: number | null; axis2: [number, number, number] | null; T: number | null;
  /** Picture hip position along the axis (for the no-ankle fallback). */
  hipAlong: number | null;
  upright: boolean;
};

function read(p: PoseView, base: Baseline | null): Reading {
  const hip = mid(p.get('left_hip'), p.get('right_hip')), sh = mid(p.get('left_shoulder'), p.get('right_shoulder'));
  const T = hip && sh ? dist(hip, sh) : null;
  const axis2 = hip && sh ? unit(sub(hip, sh)) : null;
  const a2 = base?.axis2 ?? axis2;
  let h2: number | null = null;
  // Side-on: the lower ankle (the flat front foot). Facing the phone (front, 45°) the foot stepping towards it looks
  // lower than it is (perspective), so the higher ankle is used: measured on synthetic 2D-only lunges (README).
  const side = sideOn(p);
  if (hip && a2) for (const s of SIDES) {
    const a = p.get(`${s}_ankle`);
    if (a) { const v = dot(sub(a, hip), [a2[0], a2[1], 0]); h2 = h2 === null ? v : side ? Math.max(h2, v) : Math.min(h2, v); }
  }
  const wh = mid(p.world('left_hip'), p.world('right_hip')), ws = mid(p.world('left_shoulder'), p.world('right_shoulder'));
  const axis3 = wh && ws ? unit(sub(wh, ws)) : null;
  const a3 = base?.axis3 ?? axis3;
  let h3: number | null = null;
  if (wh && a3) for (const s of SIDES) { const a = p.world(`${s}_ankle`); if (a) h3 = Math.max(h3 ?? -Infinity, dot(sub(a, wh), a3)); }
  const tilt = torsoTilt(p);
  return {
    h3, axis3, h2, axis2, T,
    hipAlong: hip && a2 ? dot([hip[0], hip[1], 0], [a2[0], a2[1], 0]) : null,
    upright: tilt !== null && tilt < SUPPORT.STANDING.UPRIGHT_DEG,
  };
}

type Baseline = {
  h3: number | null; axis3: [number, number, number] | null;
  h2: number | null; axis2: [number, number, number] | null; T: number; hipAlong: number | null;
};

/** Standing references: the frames upright with the hips at their highest lately (median of BASE_FRAMES). */
function createBaseline() {
  let buf: Reading[] = [];
  let tops: number[] = [];
  let ready: Baseline | null = null;
  // No ankle seen at all: how high the hips are in the picture, per torso (higher = larger), stands in.
  const heightOf = (r: Reading) => (r.h3 !== null ? r.h3 : r.h2 !== null && r.T ? r.h2 / r.T : r.hipAlong !== null && r.T ? -r.hipAlong / r.T : null);
  return {
    get value() { return ready; },
    push(r: Reading) {
      const C = L();
      const h = heightOf(r);
      if (h === null || r.T === null || r.T <= 0) return;
      tops.push(h);
      if (tops.length > C.TOP_FRAMES) tops = tops.slice(-C.TOP_FRAMES);
      // "At their highest": near the 80th percentile of the recent heights, not the maximum (one noisy frame would
      // set a top nobody reaches again and the baseline would never fill).
      const high = [...tops].sort((x, y) => x - y)[Math.floor(0.8 * (tops.length - 1))];
      if (!r.upright || h < high - C.STAND_BAND * Math.abs(high)) return; // abs: the no-ankle stand-in is negative
      buf.push(r);
      if (buf.length > C.BASE_FRAMES * 3) buf.shift();
      if (buf.length < C.BASE_FRAMES) return;
      const col = (f: (x: Reading) => number | null) => buf.map(f).filter((v): v is number => v !== null && Number.isFinite(v));
      const med = (f: (x: Reading) => number | null) => { const c = col(f); return c.length >= C.BASE_FRAMES / 2 ? median(c) : null; };
      const ax = (f: (x: Reading) => [number, number, number] | null) => {
        const xs = buf.map(f).filter((v): v is [number, number, number] => v !== null);
        if (!xs.length) return null;
        return unit([median(xs.map((v) => v[0])), median(xs.map((v) => v[1])), median(xs.map((v) => v[2]))]);
      };
      ready = { h3: med((x) => x.h3), axis3: ax((x) => x.axis3), h2: med((x) => x.h2), axis2: ax((x) => x.axis2), T: med((x) => x.T)!, hipAlong: med((x) => x.hipAlong) };
    },
    reset() { buf = []; tops = []; ready = null; },
  };
}

export type LungeModel = ReturnType<typeof createLungeModel>;

/**
 * One per set. `angle` drives the rep counter; `stride`, `frontKnee`, `rearKnee` and `feetHidden` are per-frame fault
 * measures; `lead` is the leg in front at the deepest point of the current rep (decision log).
 */
export function createLungeModel() {
  const base = createBaseline();
  let view: BodyView | null = null;
  let source: AngleSource | null = null;
  let inferred = false;
  let lead: Side | null = null, deepest = Infinity;
  let last: { t: PoseView; a: number | null } | null = null;
  let knees: { front: number | null; rear: number | null; lead: Side | null } = { front: null, rear: null, lead: null };

  /** Angle for this frame (cached per PoseView: the faults read the same frame). */
  const compute = (p: PoseView): number | null => {
    if (last && last.t === p) return last.a;
    const C = L();
    const r = read(p, base.value);
    base.push(r);
    const b = base.value;
    view = p.get('left_shoulder') || p.get('right_shoulder') ? (sideOn(p) ? 'side' : 'front') : view;
    let drop: number | null = null;
    if (b && r.h3 !== null && b.h3 !== null && b.h3 > 0) { drop = 1 - r.h3 / b.h3; source = 'world'; inferred = false; }
    else if (b && r.h2 !== null && b.h2 !== null && b.h2 > 0) { drop = 1 - r.h2 / b.h2; source = '2d'; inferred = false; }
    else if (b && r.hipAlong !== null && b.hipAlong !== null) {
      // No ankle seen: how far the hips moved down the body axis in the picture, against standing hip height (seen
      // ankles), else the usual hip height per torso length.
      const H0 = b.h2 !== null && b.h2 > 0 ? b.h2 : SUPPORT.LEGS.HIP_HEIGHT_PER_TORSO * b.T;
      drop = (r.hipAlong - b.hipAlong) / H0; source = 'hips'; inferred = true;
    }
    // Feet apart with the legs straight already lowers the hips a little (STANCE_DROP): that is still the top.
    const a = drop === null ? null : Math.max(40, Math.min(180, 180 - (90 * Math.max(0, drop - C.STANCE_DROP)) / (C.FULL_DROP - C.STANCE_DROP)));
    // Knees only when well down: at the bottom the rear knee is clearly the lower one, near the top the legs pass
    // each other and which is "front" flips.
    knees = a !== null && a < C.KNEES_BELOW ? kneesOf(p) : { front: null, rear: null, lead: null };
    if (a !== null && a < deepest) { deepest = a; lead = knees.lead ?? lead; }
    if (a !== null && a > 170) deepest = Infinity; // back up: the next rep finds its own front leg
    last = { t: p, a };
    return a;
  };

  /** Knee angles of both legs (3D when seen, else 2D side-on); the front leg = the one whose knee is higher. */
  const kneesOf = (p: PoseView) => {
    const one = (s: Side) => {
      const w = [p.world(`${s}_hip`), p.world(`${s}_knee`), p.world(`${s}_ankle`)];
      if (w.every(Boolean)) return angle(w[0]!, w[1]!, w[2]!);
      const q = [p.get(`${s}_hip`), p.get(`${s}_knee`), p.get(`${s}_ankle`)];
      return q.every(Boolean) && sideOn(p) ? angle(q[0]!, q[1]!, q[2]!) : null;
    };
    // How far down the body axis each knee is, per standing hip height (3D when it has world points, else the picture).
    const kh = (s: Side): number | null => {
      const b = base.value;
      const wh = p.world(`${s}_hip`), wk = p.world(`${s}_knee`);
      if (b?.axis3 && b.h3 && wh && wk) return dot(sub(wk, wh), b.axis3) / b.h3;
      const hip = p.get(`${s}_hip`), k = p.get(`${s}_knee`), ax = b?.axis2;
      return hip && k && ax && b?.h2 ? dot(sub(k, hip), [ax[0], ax[1], 0]) / b.h2 : null;
    };
    const l = kh('left'), r = kh('right');
    let front: Side;
    if (l !== null && r !== null) front = l < r ? 'left' : 'right'; // smaller = higher up the body axis (nearer the hips)
    else if (l !== null || r !== null) {
      // One knee seen (side view, the far leg hidden): near hip level = the front leg; well below = the rear leg.
      const seen: Side = l !== null ? 'left' : 'right', v = (l ?? r)!;
      front = v < L().FRONT_KNEE_DOWN ? seen : seen === 'left' ? 'right' : 'left';
    } else return { front: null, rear: null, lead: null };
    return { front: one(front), rear: one(front === 'left' ? 'right' : 'left'), lead: front };
  };

  /** Feet apart along the way the person faces, per standing hip height (3D; 2D only side-on). */
  const stride = (p: PoseView): number | null => {
    compute(p);
    const b = base.value;
    const la = p.world('left_ankle'), ra = p.world('right_ankle'), lh = p.world('left_hip'), rh = p.world('right_hip');
    if (b?.h3 && b.axis3 && la && ra && lh && rh) {
      const across = sub(lh, rh);
      const face = unit(cross(b.axis3, across));
      if (face) return Math.abs(dot(sub(la, ra), face)) / b.h3;
    }
    const l2 = p.get('left_ankle'), r2 = p.get('right_ankle');
    if (b?.h2 && b.axis2 && l2 && r2 && sideOn(p)) {
      const perp: [number, number, number] = [-b.axis2[1], b.axis2[0], 0];
      return Math.abs(dot(sub(l2, r2), perp)) / b.h2;
    }
    return null;
  };

  // defineProperties, not Object.assign: assign would copy the getters' values once instead of the getters.
  const angleMeasure = Object.defineProperties((p: PoseView) => compute(p), {
    inferred: { get: () => inferred },
    view: { get: () => view },
    source: { get: () => source },
    /** The leg in front at the deepest point of the current / last rep. */
    lead: { get: () => lead },
    reset: { value: () => { base.reset(); last = null; deepest = Infinity; lead = null; } },
  });

  return {
    angle: angleMeasure as TrackedMeasure & { view: BodyView | null; source: AngleSource | null; lead: Side | null; reset(): void },
    stride: (p: PoseView) => stride(p),
    frontKnee: (p: PoseView) => { compute(p); return knees.front; },
    rearKnee: (p: PoseView) => { compute(p); return knees.rear; },
    /** 1 while the depth comes from the hips alone (no foot seen), else 0. */
    feetHidden: (p: PoseView) => { const a = compute(p); return a === null ? null : source === 'hips' ? 1 : 0; },
  };
}

function cross(a: readonly number[], b: readonly number[]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
