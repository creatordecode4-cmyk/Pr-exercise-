// What ONE frame (or half a second of them) says about a push-up filmed from the front: the readings the counter
// (front-count.ts) and the start position (front-setup.ts) share. BOT practice only.
import { inFrame, jointWord } from './frame.ts';
import { FRONT, FRONT_BACK, FRONT_FACE } from './front.ts';
import { dist, facingRatio, poseView } from './geometry.ts';
import type { Frame, Joint, PoseView } from './types.ts';

export const FRONT_COUNT = {
  /** reach / top reach at the bottom: at or under this = full depth (elbow about 100° or less). */
  DEEP: 0.76,
  /** ...and the shoulders at least this far down in the picture (shoulder widths). */
  DROP: 0.28,
  /** An attempt starts under LEAVE of the top reach and ends back over BACK. Over AT_TOP = still at the top (timing). */
  LEAVE: 0.94, BACK: 0.95, AT_TOP: 0.97,
  /** A dip that never got under this share of the top reach is movement at the top, not an attempt. */
  TRY: 0.93,
  /** Hips, knees and feet surer than this are clearly seen. Under it the model is guessing where they are: ignored. */
  CLEAR: 0.7,
  /** Shoulder width / arm length in the picture (about 0.6 facing the phone, more when low): under this = turned away. */
  TURNED: 0.35,
  /** At the top: the hands this far below the shoulders (shoulder widths), arms this straight in the picture. */
  TOP_UP: 1.1, STRAIGHT: 0.9,
  /** Hands at least this far apart (shoulder widths): closer together they rest on the knees, not on the floor. */
  APART: 0.85,
  /** Hips clearly seen but the legs not: hands no lower than the hips (plus this, shoulder widths) = standing or sitting. */
  HANDS_HIPS: 0.3,
  /** At the bottom the shoulder-to-elbow height is at most this share of what it was at the top. */
  BEND: 0.85,
  /** Elbows seen in at least this share of a rep. */
  ELBOWS_SHARE: 0.2,
  /** Knees clearly seen, feet not: knees that move down less than this share of the shoulders' way rest on the floor. */
  KNEE_STILL: 0.08,
  /** Lying, not standing or squatting: feet at most this far under the shoulders in the picture (shoulder widths). */
  FEET_DROP: 2,
  /** Hands on the floor: the wrists are not above the feet in the picture by more than this (shoulder widths). */
  HANDS_LOW: 0.2,
  /** ...and each hand and foot stays within this of where it was at the top (shoulder widths), in more than MOVED_SHARE of the readings. */
  HANDS_MOVE: 0.8, FEET_MOVE: 0.8, MOVED_SHARE: 0.5,
  /**
   * ...and the shoulders keep their size in the picture to this share: more = rocking or crouching back, not going down.
   * Close to the phone a small move changes the size more: SIZE_NEAR x shoulder width (image heights), when that is larger.
   */
  SIZE: 0.25, SIZE_NEAR: 0.7,
  /** ...and move back from the phone, or towards it, by at most this (m): sitting back on the heels, or leaning forward from sitting. */
  SWAY_M: 0.12,
  /** Shoulder width is averaged over about this long. */
  WIDTH_MS: 300,
  /** Hips off the shoulder-to-foot line by more than about 30 cm (shoulder widths, before perspective): low hips are fine in practice, a folded body is not. */
  HIP_LINE: 0.8,
  /** Still at the top this long before the first rep. */
  ARM_MS: 500,
  /** ...with the reach staying within this share. */
  STEADY: 0.08,
  /** Legs clearly seen in this share of a rep's frames, and the knees clearly up in that share of those = legs checked. */
  LEGS_SHARE: 0.8, KNEES_SHARE: 0.7,
  /** Knees clearly down in this share of the readings (at least KNEE_READS of them) = on the knees. */
  DOWN_SHARE: 0.5, KNEE_READS: 2,
  /** The hip line is judged from this many readings on, knees that stay still from this share of the frames (landmarks drop out). */
  HIP_READS: 3, LEGS_SOME: 0.2,
  /** At the top: the body in position not seen for longer than this = start again from a still top. */
  BLIND_MS: 500,
  /** During a rep only the shoulders are needed. Not seen for longer than this = the rep is over, and said why. */
  LOST_MS: 1000,
  /** Shoulders this much narrower than at the top = really turned away during a rep. */
  TURN_SIZE: 0.6,
  /** Arms straight again, hands somewhere else than before: the rep ends after this long. */
  SETTLE_MS: 300,
  /** The top is one place: shoulder height (shoulder widths) and size (share), distance to the phone (m) at most this far off. Else the person got up or moved: a new top first. */
  BACK_Y: 0.4, BACK_SIZE: 0.15, BACK_M: 0.25,
  /** Nothing can be counted for this long: say exactly what is missing. Too close, or an arm cut off: sooner. */
  SAY_MS: 5000, SAY_CLOSE_MS: 1000,
  /**
   * Readings further apart than CROSS_MS (a 15 fps phone has 67 ms) don't tell when the half-way line was crossed: the time
   * between them is not given to the rep. A gap of LOW_GAP_MS around the lower half could hide a whole trip up and down again
   * (0.2 s of a 0.4 s bounce), so two bounces would look like one slow rep: not counted.
   */
  CROSS_MS: 100, LOW_GAP_MS: 200,
  /** ...unless it is this short and the shoulders were at the very bottom (this share of the way up) before and after it: a blink at the bottom. */
  BOTTOM_GAP_MS: 350, BOTTOM: 0.25,
  /** A knee, foot or hand missing for a blink of the pose model still counts as seen this long. */
  BLINK_MS: 200,
  /** The filter was made for degrees: readings in shoulder widths are scaled up for it, or it lags half a rep behind. */
  SCALE: 100,
  /**
   * A rep of MIN_REP_MS spends 0.37 to 0.47 of it in its lower half (measured on the test bodies). Less than the top of that
   * range = too fast, so no bounce under MIN_REP_MS passes; the price is that some 0.9 s reps are not counted.
   */
  LOW_HALF: 0.475,
  /** An attempt that lasts longer than this is dropped (resting on the floor). */
  MAX_MS: 12_000,
} as const;

export type FrontFrame = {
  /** Hands below the shoulders, facing the phone, and nothing clearly seen says standing or sitting. */
  lying: boolean;
  /** ...and the arms straight: the top of a push-up. */
  atTop: boolean;
  /** Turned away from the phone (side-on). `upright` = clearly standing or sitting. */
  turned: boolean; upright: boolean;
  /** Hips, knees and feet all clearly seen, inside the picture. */
  legs: boolean;
  /** Shoulder width in the picture, the shoulders' height, and shoulder-to-hand distance in shoulder widths (NaN = no hand). */
  sw: number; y: number; reach: number;
  /** The two shoulders. */
  left: readonly [number, number, ...number[]]; right: readonly [number, number, ...number[]];
  /** Shoulder-to-elbow height, shoulder widths (NaN = an elbow not seen). */
  bend: number;
  wrists: [number, number, number, number] | null;
  /** Middle of the feet / height of the knees, null = not both clearly seen. */
  feet: [number, number] | null; knees: number | null;
  /** Hip distance from the shoulder-to-foot line (shoulder widths, at the hips), null = not clearly seen. */
  hipOff: number | null;
};

/** The six joints everything is counted from. */
export const ARMS: readonly Joint[] = ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist'];

/** Joints kept through a blink. */
const HELD: readonly Joint[] = [...ARMS.slice(2), 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];

/** The same view, but only joints that are clearly seen and inside the picture. */
export const clearly = (frame: Frame, p: PoseView, aspect: number): PoseView =>
  ({ ...p, get: (j) => { const l = frame.j[j]; return l && l[3] >= FRONT_COUNT.CLEAR && inFrame(l, aspect) ? p.get(j) : null; } });

/**
 * How far down the shoulder-to-foot line of a straight body the hips are in the picture: 0.45 from 3 m, 0.6 from 0.8 m.
 * Shoulders 0.38 m wide, hips 0.47 m and feet 1.3 m behind them, a usual selfie camera (focal length 0.8 picture heights).
 */
/** About how far the shoulders are from the phone (m). */
export const metresAway = (sw: number) => (0.38 * 0.8) / sw;
const hipShare = (sw: number) => { const near = metresAway(sw), far = near + 1.3; return (0.36 * far) / (0.64 * near + 0.36 * far); };
/** Hips are further away than the shoulders, so the same bend looks smaller in the picture, more so from close by. */
const hipSize = (sw: number) => metresAway(sw) / (metresAway(sw) + 0.47);

/** What one frame says about a push-up filmed from the front. null = no shoulders. */
export function readFront(frame: Frame, aspect: number): FrontFrame | null {
  const C = FRONT_COUNT, p = poseView(frame);
  const ls = p.get('left_shoulder'), rs = p.get('right_shoulder');
  if (!ls || !rs) return null;
  const sw = dist(ls, rs);
  if (!(sw > 0)) return null;
  // Elbows and hands out of the picture are guesses.
  const inView = (j: Joint) => (frame.j[j] && inFrame(frame.j[j]!, aspect) ? p.get(j) : null);
  const lw = inView('left_wrist'), rw = inView('right_wrist'), le = inView('left_elbow'), re = inView('right_elbow');
  const y = (ls[1] + rs[1]) / 2;
  const reach = lw && rw ? (dist(ls, lw) + dist(rs, rw)) / 2 / sw : NaN;
  const arm = lw && rw && le && re ? (dist(ls, le) + dist(le, lw) + dist(rs, re) + dist(re, rw)) / 2 / sw : reach;
  const hand = lw && rw ? Math.min(lw[1], rw[1]) : null; // the higher hand
  const turned = arm > 1 / C.TURNED;

  const c = clearly(frame, p, aspect);
  const lh = c.get('left_hip'), rh = c.get('right_hip'), lk = c.get('left_knee'), rk = c.get('right_knee'), la = c.get('left_ankle'), ra = c.get('right_ankle');
  const hips = lh && rh ? (lh[1] + rh[1]) / 2 : null;
  const legs = !!(lh && rh && lk && rk && la && ra);
  const feet = legs ? (la[1] + ra[1]) / 2 : null;
  const ratio = legs ? facingRatio(c) : null;
  const upright = feet !== null
    ? (ratio !== null && ratio < FRONT.PRONE_RATIO) || (feet - y) / sw > C.FEET_DROP || (hand !== null && hand < feet - C.HANDS_LOW * sw)
    : hips !== null && hand !== null && hand < hips + C.HANDS_HIPS * sw;
  const lying = hand !== null && hand > y && !turned && !upright && dist(lw!, rw!) >= C.APART * sw;
  return { lying, atTop: lying && (hand! - y) / sw >= C.TOP_UP && reach >= C.STRAIGHT * arm, turned, upright, legs, sw, y, reach, left: ls, right: rs,
    bend: le && re ? ((le[1] + re[1]) / 2 - y) / sw : NaN,
    wrists: lw && rw ? [lw[0], lw[1], rw[0], rw[1]] : null,
    feet: legs ? [(la[0] + ra[0]) / 2, (la[1] + ra[1]) / 2] : null, knees: lk && rk ? (lk[1] + rk[1]) / 2 : null,
    hipOff: feet !== null ? (hips! - (y + hipShare(sw) * (feet - y))) / sw / hipSize(sw) : null };
}

/**
 * An elbow, hand, hip, knee or foot missing for a blink of the pose model is where it was; a shoulder is where the other shoulder says (they
 * move together, so the way down is still measured). Longer = really not seen. Both shoulders missing = nothing is made up.
 */
export function holdBlinks() {
  let across: { t: number; d: [number, number] } | null = null; // left shoulder to right shoulder
  const last = new Map<Joint, { t: number; l: NonNullable<Frame['j'][Joint]> }>();
  return (frame: Frame): Frame => {
    const p = poseView(frame);
    const j = { ...frame.j };
    for (const k of HELD) {
      const seen = p.get(k) ? frame.j[k] : undefined, was = last.get(k);
      if (seen) last.set(k, { t: frame.t, l: seen });
      else if (was && frame.t - was.t <= FRONT_COUNT.BLINK_MS) j[k] = was.l;
    }
    const l = p.get('left_shoulder') ? frame.j.left_shoulder! : null, r = p.get('right_shoulder') ? frame.j.right_shoulder! : null;
    if (l && r) across = { t: frame.t, d: [r[0] - l[0], r[1] - l[1]] };
    else if ((l || r) && across && frame.t - across.t <= FRONT_COUNT.BLINK_MS) {
      const [dx, dy] = across.d;
      if (l) j.right_shoulder = [l[0] + dx, l[1] + dy, 0, l[3]];
      else j.left_shoulder = [r![0] - dx, r![1] - dy, 0, r![3]];
    }
    return { t: frame.t, j };
  };
}

/** The one thing that stops the counting, in words. `back` = too close, `arms` = an arm joint not seen. */
export type FrontNeed = { id: 'enter' | 'back' | 'closer' | 'face' | 'arms' | 'pushup' | 'lock' | 'hold'; text: string };
const NEED = {
  /** Of the recent frames, at least this share must be fine. */
  SHARE: 0.8,
  /** Shoulders wider than this share of the picture's width = too close; with an arm cut off, already from the second. */
  CLOSE: 0.72, CLOSE_CUT: 0.33,
  /** Shoulders narrower than this (image heights) = too far: about 3.5 m away. */
  FAR: 0.08,
} as const;

/** "your left elbow", "your elbows": the arm joints this check fails for in too many frames. */
function naming(frames: readonly Frame[], ok: (f: Frame, j: Joint) => boolean): string | null {
  const bad = ARMS.filter((j) => frames.filter((f) => ok(f, j)).length < frames.length * NEED.SHARE);
  if (!bad.length) return null;
  const word = jointWord(bad[0]).replace('wrist', 'hand');
  return bad.includes(bad[0].replace('left', 'right') as Joint) && bad[0].startsWith('left') ? `your ${word}s` : `your ${bad[0].split('_')[0]} ${word}`;
}

/**
 * What is missing before a push-up can be counted, most useful first; null = in position, arms straight. The same
 * readings the counter needs, so a clock never starts where nothing can count, and nobody waits without knowing why.
 */
export function frontNeed(recent: readonly Frame[], aspect: number): FrontNeed | null {
  const steady = holdBlinks();
  const frames = recent.filter((f) => f.j.left_shoulder && f.j.right_shoulder).map(steady);
  if (!frames.length || frames.length < recent.length * 0.3) return { id: 'enter', text: 'Step into the picture' };
  const most = (ok: (f: Frame) => boolean) => frames.filter(ok).length >= frames.length * NEED.SHARE;
  // Even a guessed shoulder shows how big the body is.
  const wide = (f: Frame) => Math.abs(f.j.left_shoulder![0] - f.j.right_shoulder![0]) / aspect;
  const out = naming(frames, (f, j) => f.j[j] !== undefined && inFrame(f.j[j]!, aspect));
  if (!most((f) => wide(f) < NEED.CLOSE) || (out && !most((f) => wide(f) < NEED.CLOSE_CUT))) return { id: 'back', text: FRONT_BACK };
  if (out) return { id: 'arms', text: `Not in the picture: ${out}` };
  const hidden = naming(frames, (f, j) => poseView(f).get(j) !== null);
  if (hidden) return { id: 'arms', text: `I can't see ${hidden}` };
  const reads = frames.map((f) => readFront(f, aspect)!);
  const all = (ok: (r: FrontFrame) => boolean) => reads.filter(ok).length >= reads.length * NEED.SHARE;
  if (!all((r) => !r.turned)) return { id: 'face', text: FRONT_FACE };
  if (!all((r) => r.sw >= NEED.FAR)) return { id: 'closer', text: 'Come closer' };
  if (!all((r) => r.lying)) return { id: 'pushup', text: 'Get into push-up position, hands on the floor' };
  if (!all((r) => r.atTop)) return { id: 'lock', text: 'Straighten your arms' };
  return null;
}
