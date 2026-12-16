// "Genuinely visible" landmarks. Real videos (Dec 2026): with the phone on the floor close to the face, the hips,
// knees and ankles are out of the picture and the model INVENTS them, often with middling confidence. Every rule
// with support checks reads frames through this filter, so invented points are simply missing.
import { inFrame } from '../frame.ts';
import type { Frame, Joint } from '../types.ts';
import { SUPPORT } from './config.ts';

const BODY_BELOW_WAIST = /_(hip|knee|ankle|heel|foot_index)$/;

/**
 * Is this landmark genuinely seen: inside the picture away from the edge, and for hips and legs, confident?
 * `upperEdge`: a smaller margin for the upper body (pull-ups and dips filmed from below: the elbows really are near the
 * top edge). Hips and legs always keep SUPPORT.EDGE.
 */
export function genuine(j: Joint, l: readonly number[] | undefined, aspect: number, upperEdge?: number): boolean {
  if (!l) return false;
  const m = upperEdge !== undefined && !BODY_BELOW_WAIST.test(j) ? upperEdge : SUPPORT.EDGE;
  if (!(l[0] >= m && l[0] <= aspect - m && l[1] >= m && l[1] <= 1 - m)) return false;
  return !BODY_BELOW_WAIST.test(j) || l[3] >= SUPPORT.TRUST_CONF;
}

/** The frame with every landmark that is not genuinely seen removed (picture and 3D world points alike). */
export function genuineFrame(frame: Frame, aspect: number, upperEdge?: number): Frame {
  const j: Frame['j'] = {};
  const w: NonNullable<Frame['w']> = {};
  for (const [k, l] of Object.entries(frame.j) as [Joint, NonNullable<Frame['j'][Joint]>][]) {
    if (!genuine(k, l, aspect, upperEdge)) continue;
    j[k] = l;
    const wk = frame.w?.[k];
    if (wk) w[k] = wk;
  }
  return frame.w ? { t: frame.t, j, w } : { t: frame.t, j };
}

/**
 * Is the lower body really in the picture? Some side needs a genuinely seen hip AND its knee or ankle inside the
 * picture (away from the edge; any confidence, so legs hidden by loose trousers still count as in the picture).
 * Real video 3: phone 1 m ahead, low: the hips were invented on the belly with good confidence, but the knees and
 * ankles were placed outside the picture. `raw` = the frame before the genuine filter.
 */
export function lowerBodySeen(raw: Frame, aspect: number): boolean {
  const m = SUPPORT.EDGE;
  const inside = (l: readonly number[] | undefined): l is readonly number[] => !!l && l[0] >= m && l[0] <= aspect - m && l[1] >= m && l[1] <= 1 - m;
  return (['left', 'right'] as const).some((s) => {
    const hip = raw.j[`${s}_hip`], sh = raw.j[`${s}_shoulder`];
    if (!genuine(`${s}_hip`, hip, aspect) || !hip) return false;
    // A real leg reaches away from the hip. Browser check with only the upper body in the picture: the model put
    // the hips (confidence 1.0), knees AND ankles inside the picture, crumpled onto the torso (knee 0.05 from the
    // hip, torso 0.29 long).
    const torso = sh ? Math.hypot(sh[0] - hip[0], sh[1] - hip[1]) : 0;
    const leg = (l: readonly number[] | undefined, min: number) => inside(l) && Math.hypot(l[0] - hip[0], l[1] - hip[1]) >= min * torso;
    return leg(raw.j[`${s}_knee`], SUPPORT.LEG_MIN.knee) || leg(raw.j[`${s}_ankle`], SUPPORT.LEG_MIN.ankle);
  });
}

/**
 * Drops hips that cannot be real hips: closer to the shoulder than HIP_MIN x the upper arm (same side, in the picture),
 * or, with no elbow seen, HIP_MIN_SW x the shoulder width. Real video (Dec 2026, phone ~1 m away during pull-ups):
 * confident hips drawn on the belly. The torso is about 1.7 upper arms long, and both shrink alike when seen at a
 * slant, so this holds from below or above too.
 */
export function plausibleHips(f: Frame): Frame {
  const j: Frame['j'] = { ...f.j };
  const d = (a?: readonly number[], b?: readonly number[]) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null);
  const sw = d(f.j.left_shoulder, f.j.right_shoulder);
  let dropped = false;
  for (const s of ['left', 'right'] as const) {
    const hip = f.j[`${s}_hip`], sh = f.j[`${s}_shoulder`];
    if (!hip || !sh) continue;
    const torso = d(sh, hip)!, ua = d(sh, f.j[`${s}_elbow`]);
    const min = ua !== null ? SUPPORT.HIP_MIN * ua : sw !== null ? SUPPORT.HIP_MIN_SW * sw : 0;
    if (torso < min) { delete j[`${s}_hip`]; dropped = true; }
  }
  // One hip on the belly means the other is a guess too, and the legs hang from them.
  if (dropped) for (const k of Object.keys(j) as Joint[]) if (BODY_BELOW_WAIST.test(k)) delete j[k];
  return { ...f, j };
}

/**
 * What the stick figure may draw: genuinely seen joints only. When the lower body is not in the picture, an
 * upper-body figure: no hips, knees, ankles or feet at all (an invented hip drew a "torso" on the belly).
 */
/** Face points: never drawn when the person is seen from behind (no face there; a detector still guesses one). */
const FACE = /^(nose|mouth|(left|right)_(eye|ear)|(left|right)_eye_(inner|outer))/;

/** noFace: seen from behind (back view), the nose / eyes / ears are dropped, so no face is drawn on a back. */
export function drawableFrame(raw: Frame, aspect: number, upperOnly = false, noFace = false): Frame {
  if (noFace) raw = { ...raw, j: Object.fromEntries(Object.entries(raw.j).filter(([k]) => !FACE.test(k))) as Frame['j'] };
  const g = plausibleHips(genuineFrame(raw, aspect));
  // upperOnly: the session already counts in the close / upper-body view, so one frame where invented legs look
  // plausible must not flash a torso back onto the screen
  if (!upperOnly && lowerBodySeen(raw, aspect)) return g;
  const j: Frame['j'] = {};
  for (const [k, l] of Object.entries(g.j) as [Joint, NonNullable<Frame['j'][Joint]>][]) if (!BODY_BELOW_WAIST.test(k)) j[k] = l;
  return { t: g.t, j };
}

export { inFrame };
