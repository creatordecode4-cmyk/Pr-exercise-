// Tracking helpers for the pull-up / dip counter (support/cycle.ts). Pure and stateful per set, unit-tested in
// tests/track.test.ts. Thresholds: config.ts SUPPORT.TRACK.
//
// Why (real phone video, Dec 2026, after PR #29): shallow back-to-back pull-ups merged into one, and a person walking
// in front of the phone at the start made a phantom "not counted". These pieces decide WHEN counting may happen
// (visibility, body scale, drift, identity switches) and WHERE the resting level is; cycle.ts decides what a rep is.
import type { Frame, Joint, Landmark } from '../types.ts';
import { SUPPORT } from './config.ts';

type V2 = [number, number];
const T = () => SUPPORT.TRACK;

/**
 * Joint visibility with hysteresis and a picture-edge check. A joint is admitted at VIS_ADMIT and kept until it falls
 * below VIS_DROP, so a joint hovering around one threshold does not flicker in and out. A point within EDGE_FRAC of
 * the picture's edge, or outside it, is the detector's guess (extrapolated), never admitted.
 * Returns a copy of the frame: admitted joints keep their visibility (raised to VIS_ADMIT if it sagged in between),
 * the rest get visibility 0. `aspect` = picture width / height (frame x runs 0..aspect); null = unknown, then only
 * the left, top and bottom edges are checked.
 */
/** The joints the arm / shoulder checks use: the only ones whose thresholds are relaxed in a backlit scene. */
export const ARM_JOINTS: ReadonlySet<Joint> = new Set<Joint>(['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist']);

export function createVisFilter(aspect: number | null) {
  const admitted = new Set<Joint>();
  return {
    /** `relax`: backlit / low visibility, the ARM_JOINTS are admitted at RELAX_VIS_ADMIT and kept to RELAX_VIS_DROP. */
    push(f: Frame, relax = false): Frame {
      const c = T(), e = c.EDGE_FRAC;
      const j: Frame['j'] = {};
      for (const [k, l] of Object.entries(f.j) as [Joint, Landmark][]) {
        if (!l) continue;
        const w = aspect ?? 1;
        const inside = l[0] >= e * w && (aspect === null || l[0] <= aspect * (1 - e)) && l[1] >= e && l[1] <= 1 - e;
        const v = l[3];
        const low = relax && ARM_JOINTS.has(k);
        const keep = inside && (admitted.has(k) ? v >= (low ? c.RELAX_VIS_DROP : c.VIS_DROP) : v >= (low ? c.RELAX_VIS_ADMIT : c.VIS_ADMIT));
        if (keep) admitted.add(k); else admitted.delete(k);
        j[k] = keep ? [l[0], l[1], l[2], Math.max(v, c.VIS_ADMIT)] : [l[0], l[1], l[2], 0];
      }
      return { ...f, j };
    },
    has(k: Joint) { return admitted.has(k); },
    reset() { admitted.clear(); },
  };
}

const pt = (f: Frame, k: Joint): V2 | null => { const l = f.j[k]; return l && l[3] > 0 ? [l[0], l[1]] : null; };
const mid = (a: V2 | null, b: V2 | null): V2 | null => (a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a ?? b);
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** Joints whose one-frame jump says "a different body" (identity switch) or a tracking glitch. */
const KEY: Joint[] = ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'nose', 'left_hip', 'right_hip'];

export type BodyFrame = {
  /** Torso scale L this frame (picture heights): the running median, null until there is one. */
  L: number | null;
  /** Shoulder or hip midpoint used for drift (hips when seen), picture coordinates. */
  anchor: V2 | null;
  /** This frame looks like another body or a tracking glitch: everything open must be dropped. */
  glitch: string | null;
  /** The running scale is within TRACK.L_MIN..L_MAX picture heights. */
  scaleOk: boolean;
  /** This frame's own torso length and shoulder width (not medians), null when not seen. */
  torso: number | null;
  sw: number | null;
};

/**
 * Torso scale L = running median of max(2D torso length, 2D shoulder width) over the hang; a frame changing it by more
 * than L_REJECT is not added. Hips lost: L holds; if it is not set yet, the larger of shoulder width x TORSO_PER_SW and
 * upper arm x TORSO_PER_UA (side-on the shoulder width is near 0).
 * Glitch / identity switch: the torso or the shoulder width changes by more than GLITCH_SCALE against the median of
 * the last GLITCH_REF frames, or the shoulder midpoint (or three key joints at once) moves more than GLITCH_JUMP x L
 * from the previous frame (more allowed at slow frame rates), and it is STILL so on the next frame (against the same
 * frame before the jump): another body stays, a one-frame detector spike does not
 * (one elbow spiking is absorbed by the model's median filter; resetting on it would make counting fragile).
 * Feed it frames from createVisFilter (hidden joints have visibility 0).
 */
export function createBodyScale() {
  let hist: number[] = [];
  let L: number | null = null;
  type Snap = { t: number; torso: number | null; sw: number | null; pts: Partial<Record<Joint, V2>> };
  let recent: Snap[] = [];
  let pending: string | null = null;
  const medOf = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? median(v) : null; };
  const deviation = (now: Snap, ref: Snap[], dt: number): string | null => {
    const c = T();
    const torso = medOf(ref.map((r) => r.torso)), sw = medOf(ref.map((r) => r.sw));
    const ratio = (a: number | null, b: number | null) => (a !== null && b !== null && a > 0.5 * L! && b > 0.5 * L! ? Math.abs(a / b - 1) : 0);
    const ds = Math.max(ratio(now.torso, torso), ratio(now.sw, sw));
    if (ds > c.GLITCH_SCALE) return `body scale changed ${Math.round(ds * 100)}%`;
    const lim = c.GLITCH_JUMP * L! * Math.max(1, dt / c.GLITCH_FRAME_MS);
    // Positions: against the last frame before the jump (frame to frame, so a fast but real pull is not a jump).
    const last = ref[ref.length - 1];
    const away = (a: V2 | undefined, b: V2 | undefined) => !!a && !!b && dist(a, b) > lim;
    const jumped = KEY.filter((k) => away(now.pts[k], last.pts[k]));
    // The shoulder midpoint (two points, so half the noise), or three key joints at once.
    const sMid = (r: Snap) => (r.pts.left_shoulder && r.pts.right_shoulder ? mid(r.pts.left_shoulder, r.pts.right_shoulder) ?? undefined : undefined);
    if (away(sMid(now), sMid(last))) return `shoulders jumped over ${c.GLITCH_JUMP} L`;
    if (jumped.length >= 3) return `${jumped.map((k) => k.replace('_', ' ')).join(', ')} jumped over ${c.GLITCH_JUMP} L`;
    return null;
  };
  return {
    push(f: Frame): BodyFrame {
      const c = T();
      const ls = pt(f, 'left_shoulder'), rs = pt(f, 'right_shoulder'), lh = pt(f, 'left_hip'), rh = pt(f, 'right_hip');
      const S = mid(ls, rs), H = mid(lh, rh);
      const sw = ls && rs ? dist(ls, rs) : null;
      const torso = S && H ? dist(S, H) : null;
      const pts: Partial<Record<Joint, V2>> = {};
      for (const k of KEY) { const p = pt(f, k); if (p) pts[k] = p; }
      const now: Snap = { t: f.t, torso, sw, pts };
      // Two frames in a row unlike the frames before the first: a glitch. The reference stays the frames before it.
      let glitch: string | null = null;
      const ref = pending ? recent.slice(0, -1) : recent;
      const dev = L !== null && ref.length >= 2 ? deviation(now, ref, (f.t - ref[ref.length - 1].t) / (pending ? 2 : 1)) : null;
      if (pending && dev) glitch = `${dev} (2 frames)`;
      pending = glitch ? null : (pending ? null : dev);
      // Hips lost before L exists: the shoulder width (near 0 side-on) or the upper arm, scaled to a torso.
      const ua = Math.max(...(['left', 'right'] as const).map((sd) => { const a = pt(f, `${sd}_shoulder`), b = pt(f, `${sd}_elbow`); return a && b ? dist(a, b) : 0; }));
      const guess = Math.max((sw ?? 0) * c.TORSO_PER_SW, ua * c.TORSO_PER_UA);
      const raw = torso !== null ? Math.max(torso, sw ?? 0) : L === null && guess > 0 ? guess : null;
      if (glitch) { hist = []; L = null; recent = []; }
      else {
        if (!pending && raw !== null && (L === null || Math.abs(raw / L - 1) <= c.L_REJECT)) {
          hist.push(raw);
          if (hist.length > c.L_FRAMES) hist.shift();
          L = median(hist);
        }
        recent.push(now);
        if (recent.length > c.GLITCH_REF + 1) recent.shift();
      }
      return { L, anchor: H ?? S, glitch, scaleOk: L !== null && L >= c.L_MIN && L <= c.L_MAX, torso, sw };
    },
    get L() { return L; },
    reset() { hist = []; L = null; recent = []; pending = null; },
  };
}

/**
 * Drift of the body over the last window (ms): the extent of the anchor's path (hips, else shoulders), in L. A
 * hanging or supported body stays put; someone walking past does not. Rotation-proof (both picture axes).
 */
export function createDrift(windowMs: number) {
  let path: { t: number; p: V2 }[] = [];
  let raw: V2[] = [];
  return {
    push(p: V2 | null, t: number, L: number | null): number | null {
      if (!p || L === null) { path = []; raw = []; return null; }
      // The median of the last few points: one noisy frame is not a step.
      raw.push(p);
      if (raw.length > T().DRIFT_MEDIAN) raw.shift();
      path.push({ t, p: [median(raw.map((q) => q[0])), median(raw.map((q) => q[1]))] });
      while (path.length > 1 && t - path[0].t > windowMs) path.shift();
      const xs = path.map((q) => q.p[0]), ys = path.map((q) => q.p[1]);
      return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / L;
    },
    /** How long the path covers, ms. */
    span(t: number) { return path.length ? t - path[0].t : 0; },
    reset() { path = []; raw = []; },
  };
}

/**
 * Resting level of the signal: a low percentile (REST_PCT) of the slow samples (|speed| < REST_SPEED per second) over
 * the last REST_WINDOW_MS, re-estimated every frame, so after a run of shallow reps it follows where the body really
 * rests. 0 (the calibrated start) until REST_MIN samples exist; clamped to REST_LO..REST_HI.
 */
export function createRest() {
  let buf: { t: number; v: number }[] = [];
  let last: { t: number; v: number } | null = null;
  let rest = 0;
  return {
    push(v: number, t: number): number {
      const c = T();
      const speed = last && t > last.t ? Math.abs(v - last.v) / ((t - last.t) / 1000) : Infinity;
      last = { t, v };
      if (speed < c.REST_SPEED) buf.push({ t, v });
      while (buf.length && t - buf[0].t > c.REST_WINDOW_MS) buf.shift();
      if (buf.length >= c.REST_MIN) {
        const s = buf.map((b) => b.v).sort((a, b) => a - b);
        rest = Math.max(c.REST_LO, Math.min(c.REST_HI, s[Math.floor(c.REST_PCT * (s.length - 1))]));
      }
      return rest;
    },
    get value() { return rest; },
    reset() { buf = []; last = null; rest = 0; },
  };
}
