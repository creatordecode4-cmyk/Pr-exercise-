// "Genuinely visible" landmarks. Real videos (Dec 2026): with the phone on the floor close to the face, the hips,
// knees and ankles are out of the picture and the model INVENTS them, often with middling confidence. Every rule
// with support checks reads frames through this filter, so invented points are simply missing.
import { inFrame } from '../frame.ts';
import type { Frame, Joint } from '../types.ts';
import { SUPPORT } from './config.ts';

const BODY_BELOW_WAIST = /_(hip|knee|ankle|heel|foot_index)$/;

/** Is this landmark genuinely seen: inside the picture away from the edge, and for hips and legs, confident? */
export function genuine(j: Joint, l: readonly number[] | undefined, aspect: number): boolean {
  if (!l) return false;
  const m = SUPPORT.EDGE;
  if (!(l[0] >= m && l[0] <= aspect - m && l[1] >= m && l[1] <= 1 - m)) return false;
  return !BODY_BELOW_WAIST.test(j) || l[3] >= SUPPORT.TRUST_CONF;
}

/** The frame with every landmark that is not genuinely seen removed (picture and 3D world points alike). */
export function genuineFrame(frame: Frame, aspect: number): Frame {
  const j: Frame['j'] = {};
  const w: NonNullable<Frame['w']> = {};
  for (const [k, l] of Object.entries(frame.j) as [Joint, NonNullable<Frame['j'][Joint]>][]) {
    if (!genuine(k, l, aspect)) continue;
    j[k] = l;
    const wk = frame.w?.[k];
    if (wk) w[k] = wk;
  }
  return frame.w ? { t: frame.t, j, w } : { t: frame.t, j };
}

export { inFrame };
