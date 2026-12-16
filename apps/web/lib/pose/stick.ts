// Stick figure that copies the user's pose: thin soft limbs, small joints, a head, smoothed motion.
// Only confident points are drawn (a guessed joint is left out rather than drawn in the wrong place), and a less
// sure joint is drawn fainter, so the figure does not look messy over the video.
// Colour = form: green good, amber check, red wrong; parts with an active fault are red.
// Drawn over the video, and optionally as a small avatar in a corner (same pose, fitted to the panel).
// This file is the maths (smoothing, sizing, fitting), with no runtime imports so it is unit-tested; drawing is in stickDraw.ts.
import type { referee } from '@pr/core';

/** Points below this detector confidence are not drawn. Higher than the referee's 0.5: the figure is what people trust. */
export const DRAW_MIN_VISIBILITY = 0.65;
/** Share of the new position taken each frame (exponential smoothing). Lower = smoother, more lag. */
export const STICK_SMOOTHING = 0.45;
/** A joint unseen for longer than this is dropped from the figure (no frozen ghost limbs). ms. */
export const STICK_FORGET_MS = 250;
/** Half the joints moved more than this between frames (referee units): the whole figure snaps to the new place. */
export const STICK_BODY_JUMP = 0.12;
/** At or above this confidence a joint is drawn fully opaque; between DRAW_MIN_VISIBILITY and here it fades. */
export const DRAW_FULL_VISIBILITY = 0.9;
/** The faintest a drawn joint gets (at DRAW_MIN_VISIBILITY, or just before it is forgotten). */
export const DRAW_MIN_ALPHA = 0.25;

export type Pt = [number, number];
/** Smoothed image-space points (referee units: x 0..aspect, y 0..1) with when each was last seen. */
export type StickState = Map<referee.Joint, { p: Pt; t: number; v: number }>;

export const createStick = (): StickState => new Map();

/**
 * Updates the smoothed points from a frame. Confident joints move toward their new place; joints not seen for
 * STICK_FORGET_MS are dropped. Returns the joints to draw. Pure apart from the state map: unit-tested.
 */
export function updateStick(state: StickState, frame: referee.Frame | null, t: number): Map<referee.Joint, Pt> {
  const seen = frame ? (Object.entries(frame.j) as [referee.Joint, referee.Landmark][]).filter(([, l]) => l && l[3] >= DRAW_MIN_VISIBILITY) : [];
  // No shoulder seen: the figure has nothing to hang from. Hold the last whole figure (it fades and is forgotten after
  // STICK_FORGET_MS) instead of moving loose limbs (real video: walking past the phone broke the figure apart).
  const anchored = seen.some(([j]) => j === 'left_shoulder' || j === 'right_shoulder');
  // The whole body moved a lot at once (walking past, re-detection): every joint snaps together, so the figure never
  // shows half old and half new positions.
  const jumps = seen.flatMap(([j, l]) => { const p = state.get(j); return p ? [Math.hypot(l[0] - p.p[0], l[1] - p.p[1])] : []; }).sort((a, b) => a - b);
  const bodyJump = jumps.length >= 3 && jumps[Math.floor(jumps.length / 2)] > STICK_BODY_JUMP;
  if (anchored) {
    for (const [j, l] of seen) {
      const prev = state.get(j);
      // A big jump (new person, re-detection) snaps instead of sliding across the screen.
      const snap = bodyJump || !prev || t - prev.t > STICK_FORGET_MS || Math.hypot(l[0] - prev.p[0], l[1] - prev.p[1]) > 0.25;
      const k = snap ? 1 : STICK_SMOOTHING;
      const p: Pt = prev && !snap ? [prev.p[0] + k * (l[0] - prev.p[0]), prev.p[1] + k * (l[1] - prev.p[1])] : [l[0], l[1]];
      state.set(j, { p, t, v: l[3] });
    }
  }
  const out = new Map<referee.Joint, Pt>();
  for (const [j, v] of state) {
    if (t - v.t > STICK_FORGET_MS) state.delete(j);
    else out.set(j, v.p);
  }
  return out;
}

/**
 * How opaque to draw each joint (DRAW_MIN_ALPHA..1): from its last confidence, fading further while it is not seen.
 * Call after updateStick with the same `t`.
 */
export function stickAlphas(state: StickState, t: number): Map<referee.Joint, number> {
  const out = new Map<referee.Joint, number>();
  const span = DRAW_FULL_VISIBILITY - DRAW_MIN_VISIBILITY;
  for (const [j, { v, t: seen }] of state) {
    const conf = Math.min(1, Math.max(0, (v - DRAW_MIN_VISIBILITY) / span));
    const fresh = 1 - Math.min(1, Math.max(0, (t - seen) / STICK_FORGET_MS));
    out.set(j, DRAW_MIN_ALPHA + (1 - DRAW_MIN_ALPHA) * conf * fresh);
  }
  return out;
}

/** Body length used to size the figure: shoulder to ankle on the side that has both, in referee units. */
export function bodyLength(pts: Map<referee.Joint, Pt>): number | null {
  for (const s of ['left', 'right'] as const) {
    const a = pts.get(`${s}_shoulder`), b = pts.get(`${s}_ankle`) ?? pts.get(`${s}_hip`);
    if (a && b) return Math.hypot(a[0] - b[0], a[1] - b[1]) * (pts.has(`${s}_ankle`) ? 1 : 2);
  }
  return null;
}

/**
 * For the corner avatar: a projection that fits the figure's points into a w x h panel with padding, keeping
 * proportions. null when fewer than 3 points are seen.
 */
export function fitProject(pts: Map<referee.Joint, Pt>, w: number, h: number, mirrored: boolean, pad = 0.14) {
  const all = [...pts.values()];
  if (all.length < 3) return null;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.min((w * (1 - 2 * pad)) / Math.max(x1 - x0, 1e-3), (h * (1 - 2 * pad)) / Math.max(y1 - y0, 1e-3));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return {
    scale: s,
    project: (x: number, y: number): Pt => [w / 2 + (mirrored ? -1 : 1) * (x - cx) * s, h / 2 + (y - cy) * s],
  };
}
