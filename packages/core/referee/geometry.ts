import type { Frame, Joint, PoseView, SidePart, Vec } from './types.ts';

/** Landmarks below this confidence are treated as not seen. */
export const MIN_VISIBILITY = 0.5;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Angle at b (degrees, 0..180) between b->a and b->c. */
export function angle(a: Vec, b: Vec, c: Vec): number {
  const u = sub(a, b);
  const v = sub(c, b);
  const len = Math.sqrt(dot(u, u) * dot(v, v));
  if (len === 0) return NaN;
  return (Math.acos(Math.max(-1, Math.min(1, dot(u, v) / len))) * 180) / Math.PI;
}

/**
 * How far the hip sits off the straight shoulder-to-ankle line, vertically, as a share of body length.
 * Positive = hip lower than the line (sagging). Negative = hip higher (piking). Works facing either way.
 */
export function hipLineOffset(shoulder: Vec, hip: Vec, ankle: Vec): number {
  const line = sub(ankle, shoulder);
  const len2 = dot(line, line);
  if (len2 === 0) return NaN;
  const t = dot(sub(hip, shoulder), line) / len2;
  const lineY = shoulder[1] + t * line[1];
  return (hip[1] - lineY) / Math.sqrt(len2);
}

/** Mean of the last n values. Short window = little lag, still kills single-frame jitter. */
export function movingAverage(n: number) {
  const buf: number[] = [];
  return (v: number): number => {
    buf.push(v);
    if (buf.length > n) buf.shift();
    return buf.reduce((s, x) => s + x, 0) / buf.length;
  };
}

/**
 * One-euro filter (Casiez et al. 2012): smooths hard when the value is still, follows fast when it moves.
 * Time-based, so dropped frames don't change how much it smooths. `t` in ms. A gap longer than `resetMs` restarts it,
 * so a value coming back after a dropout isn't dragged toward the old one.
 */
export function oneEuro({ minCutoff = 1.2, beta = 0.03, dCutoff = 1, resetMs = 400 } = {}) {
  let x: number | null = null, dx = 0, last = 0;
  const alpha = (cutoff: number, dt: number) => { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); };
  return (v: number, t: number): number => {
    const dt = (t - last) / 1000;
    if (x === null || dt <= 0 || t - last > resetMs) { x = v; dx = 0; last = t; return v; }
    last = t;
    const d = (v - x) / dt;
    dx += alpha(dCutoff, dt) * (d - dx);
    x += alpha(minCutoff + beta * Math.abs(dx), dt) * (v - x);
    return x;
  };
}

const SIDE_PARTS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'] as const;

/** 2D view of a frame: z is dropped on purpose (see Landmark in types.ts). */
export function poseView(frame: Frame): PoseView {
  const get = (j: Joint): Vec | null => {
    const l = frame.j[j];
    return l && l[3] >= MIN_VISIBILITY ? [l[0], l[1], 0] : null;
  };
  // Pick the side the camera sees best (sum of visibility over the side's joints).
  const score = (s: 'left' | 'right') => SIDE_PARTS.reduce((sum, p) => sum + (frame.j[`${s}_${p}`]?.[3] ?? 0), 0);
  const best = score('left') >= score('right') ? 'left' : 'right';
  const world = (j: Joint): Vec | null => {
    const w = frame.w?.[j];
    return w && (frame.j[j]?.[3] ?? 0) >= MIN_VISIBILITY ? w : null;
  };
  return { get, side: (part: SidePart) => get(`${best}_${part}`), vis: (j: Joint) => frame.j[j]?.[3] ?? 0, world };
}

/**
 * The given chain of parts (e.g. shoulder, elbow, wrist) on the side where ALL of them are seen best this frame
 * (highest lowest-visibility). Arms are judged on their own: the body side the camera sees best can still have
 * its arm hidden behind the chest at the bottom of a push-up, while the other arm is clear.
 */
export function bestChain(p: PoseView, parts: readonly SidePart[]): { side: 'left' | 'right'; pts: Vec[] } | null {
  let best: { side: 'left' | 'right'; pts: Vec[]; v: number } | null = null;
  for (const side of ['left', 'right'] as const) {
    const pts = parts.map((part) => p.get(`${side}_${part}`));
    if (pts.some((x) => x === null)) continue;
    const v = Math.min(...parts.map((part) => p.vis(`${side}_${part}`)));
    if (!best || v > best.v) best = { side, pts: pts as Vec[], v };
  }
  return best && { side: best.side, pts: best.pts };
}

/**
 * How square-on the person is to the camera: shoulder width / torso length, in 2D.
 * Side view: near 0 (shoulders overlap). Facing the camera: roughly 0.6 or more.
 * null if it can't be told (e.g. far shoulder hidden, which itself means side-on).
 */
export function facingRatio(p: PoseView): number | null {
  const ls = p.get('left_shoulder'), rs = p.get('right_shoulder');
  const lh = p.get('left_hip'), rh = p.get('right_hip');
  if (!ls || !rs) return null;
  const hip = lh && rh ? [(lh[0] + rh[0]) / 2, (lh[1] + rh[1]) / 2, 0] as Vec : lh ?? rh;
  if (!hip) return null;
  const mid: Vec = [(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2, 0];
  const torso = dist(mid, hip);
  return torso > 0 ? dist(ls, rs) / torso : null;
}

/** Above this facingRatio the person is turned toward the camera, so side-view rules can't be trusted. */
export const FACING_LIMIT = 0.45;

/** Average of left and right values, or whichever one exists. */
export function both(f: (s: 'left' | 'right') => number | null): number | null {
  const l = f('left');
  const r = f('right');
  if (l === null || Number.isNaN(l)) return r === null || Number.isNaN(r) ? null : r;
  if (r === null || Number.isNaN(r)) return l;
  return (l + r) / 2;
}
