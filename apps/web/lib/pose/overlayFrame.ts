// The drawn skeleton's inputs (pure, unit-tested; drawing is in stickDraw.ts, the filter in the core overlay):
//  - frameTime: the frame's capture time from requestVideoFrameCallback, so the filters see when the picture was
//    taken, not when the model finished with it. Falls back to the clock when the browser gives none or a wrong one.
//  - splitGhost: the joints to draw solid (the drawable ones) and the ones to draw as dashed "ghosts" (the overlay
//    still has them, but they are too unsure to draw solid).
import type { referee } from '@pr/core';
import type { Pt } from './stick';

/** A capture time older than this, or in the future, is not trusted (ms). */
export const CAPTURE_MAX_AGE_MS = 1000;
/** Ghost joints under this visibility are not drawn at all (pure guesses). */
export const GHOST_MIN_VISIBILITY = 0.2;

/** The frame's time: rVFC captureTime when it is sane (same clock as performance.now()), else `perfNow`. */
export function frameTime(meta: { captureTime?: number } | undefined, perfNow: number): number {
  const c = meta?.captureTime;
  if (typeof c === 'number' && Number.isFinite(c) && c <= perfNow && perfNow - c <= CAPTURE_MAX_AGE_MS) return c;
  return perfNow;
}

/**
 * `overlay`: the overlay's frame (all its joints). `solid`: the joints fit to draw (drawableFrame of it). `allowed`:
 * the joints this view may draw at all (no legs in close mode, no face from the back), whatever their visibility.
 * Returns the points to draw, and which of them are ghosts.
 */
export function splitGhost(overlay: referee.Frame, solid: referee.Frame, allowed: ReadonlySet<referee.Joint>): { pts: Map<referee.Joint, Pt>; ghost: Set<referee.Joint> } {
  const pts = new Map<referee.Joint, Pt>(), ghost = new Set<referee.Joint>();
  for (const [k, l] of Object.entries(solid.j) as [referee.Joint, referee.Landmark][]) if (l) pts.set(k, [l[0], l[1]]);
  for (const [k, l] of Object.entries(overlay.j) as [referee.Joint, referee.Landmark][]) {
    if (!l || pts.has(k) || !allowed.has(k) || l[3] < GHOST_MIN_VISIBILITY) continue;
    pts.set(k, [l[0], l[1]]); ghost.add(k);
  }
  return { pts, ghost };
}
