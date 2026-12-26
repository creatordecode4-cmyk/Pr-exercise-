// Counting push-ups from the FRONT (phone in front of your head): practice matches vs a BOT only. Ranked matches, live
// matches and every other set keep createSession (side-on), which this file does not touch.
//
// What a person facing the camera shows without 3D: the shoulders come down towards the hands. Two readings, both needed:
//   reach = shoulder-to-hand distance in the picture (shoulder widths), as a share of the same distance at the top. It is
//           the straight line across the elbow, so it stands for the elbow angle: 0.76 is an elbow of about 100°, the
//           side view's "deep enough".
//   drop  = the shoulders really moved down in the picture (shoulder widths), so lifting the hands is not a rep.
// A rep counts only if ALL hold: hands on the floor and still, both knees and both feet seen, knees clearly off the
// floor, hips on the shoulder-to-foot line, full depth, back at the top, not too fast (the same MIN_REP_MS rule).
// Anything that can't be seen is never counted. UNTUNED: synthetic bodies only (tests/front-count.test.ts).
import { MIN_OWN_REP_MS, MIN_REP_MS, TOO_FAST } from './engine.ts';
import { NO_PAUSE, stepPauseClock } from './explain.ts';
import { pushup } from './exercises/pushup.ts';
import { inFrame } from './frame.ts';
import { FRONT, FRONT_BODY, FRONT_FACE, FRONT_HANDS, FRONT_KNEES_UNSURE, FRONT_LEGS, FRONT_SHALLOW, FRONT_TOP, frontKnees, KNEES_ON_FLOOR } from './front.ts';
import { dist, FACING_LIMIT, facingRatio, oneEuro, poseView } from './geometry.ts';
import { createIntegrity, INTEGRITY_REASONS, type IntegrityEvent } from './integrity.ts';
import { FACING_GATE_MS, FACING_HINT_MS, type Live, type SetResult } from './session.ts';
import type { Frame, Joint, RepEvent } from './types.ts';

export const FRONT_COUNT = {
  /** reach / top reach at the bottom: at or under this = full depth (elbow about 100° or less). */
  DEEP: 0.76,
  /** ...and the shoulders at least this far down in the picture (shoulder widths). */
  DROP: 0.28,
  /** An attempt starts under LEAVE of the top reach and ends back over BACK. Over AT_TOP = still at the top (timing). */
  LEAVE: 0.94, BACK: 0.95, AT_TOP: 0.97,
  /** A dip that never got under this share of the top reach is movement at the top, not an attempt. */
  TRY: 0.93,
  /** Lying, not standing or squatting: feet at most this far under the shoulders in the picture (shoulder widths). */
  FEET_DROP: 2,
  /** Hands on the floor: the wrists are not above the feet in the picture by more than this (shoulder widths). */
  HANDS_LOW: 0.2,
  /** ...and each hand and foot stays within this of where it was at the top (shoulder widths). */
  HANDS_MOVE: 0.35, FEET_MOVE: 0.35,
  /** ...and the shoulders keep their size in the picture to this share: more = rocking or crouching back, not going down. */
  SIZE: 0.13,
  /** Shoulder width is averaged over about this long. */
  WIDTH_MS: 300,
  /** Hips off the shoulder-to-foot line by more than this (shoulder widths) = sagging or piked. */
  HIP_LINE: 0.32,
  /** Still at the top this long before the first rep. */
  ARM_MS: 500,
  /** ...with the reach staying within this share. */
  STEADY: 0.08,
  /** Of the frames in a rep, at least this share must show both knees and both feet / the knees clearly up. */
  LEGS_SHARE: 0.8, KNEES_SHARE: 0.7,
  /** The body in position not seen for longer than this drops the attempt. */
  BLIND_MS: 500,
  /**
   * Readings further apart than CROSS_MS (a 15 fps phone has 67 ms) don't tell when the half-way line was crossed: the time
   * between them is not given to the rep. A gap of LOW_GAP_MS around the lower half could hide a whole trip up and down again
   * (0.2 s of a 0.4 s bounce), so two bounces would look like one slow rep: not counted.
   */
  CROSS_MS: 100, LOW_GAP_MS: 200,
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

type FrontFrame = {
  /** Lying towards the camera with both hands on the floor. `handsLow` = the hands part of it. */
  lying: boolean; handsLow: boolean;
  /** Shoulder width / torso (facingRatio), null = can't tell. */
  ratio: number | null;
  /** Both knees and both ankles seen, inside the picture (this frame) / the ones that are not. */
  legs: boolean; unseen: Joint[];
  /** Shoulder width in the picture, the shoulders' height, and shoulder-to-hand distance in shoulder widths. */
  sw: number; y: number; reach: number;
  wrists: [number, number, number, number] | null;
  /** Middle of the feet, null = not both seen. */
  feet: [number, number] | null;
  /** Hip distance from the shoulder-to-foot line (shoulder widths), null = not seen. */
  hipOff: number | null;
};

const LEGS: readonly Joint[] = ['left_knee', 'right_knee', 'left_ankle', 'right_ankle'];

/** What one frame says about a push-up filmed from the front. null = no shoulders. */
export function readFront(frame: Frame, aspect: number): FrontFrame | null {
  const p = poseView(frame);
  const ls = p.get('left_shoulder'), rs = p.get('right_shoulder');
  if (!ls || !rs) return null;
  const sw = dist(ls, rs);
  if (!(sw > 0)) return null;
  const ratio = facingRatio(p);
  const inView = (j: Joint) => p.get(j) !== null && inFrame(frame.j[j]!, aspect);
  const unseen = LEGS.filter((j) => !inView(j));
  // Hands out of the picture are guesses: not on the floor as far as the counter knows.
  const lw = inView('left_wrist') ? p.get('left_wrist') : null, rw = inView('right_wrist') ? p.get('right_wrist') : null;
  const y = (ls[1] + rs[1]) / 2;
  const reach = lw && rw ? (dist(ls, lw) + dist(rs, rw)) / 2 / sw : NaN;
  const la = p.get('left_ankle'), ra = p.get('right_ankle');
  const feet = la && ra ? (la[1] + ra[1]) / 2 : null;
  const handsLow = lw !== null && rw !== null && Math.min(lw[1], rw[1]) > y
    && (feet === null || Math.min(lw[1], rw[1]) >= feet - FRONT_COUNT.HANDS_LOW * sw);
  const lying = ratio !== null && ratio >= FRONT.PRONE_RATIO && handsLow && (feet === null || (feet - y) / sw <= FRONT_COUNT.FEET_DROP);
  const lh = p.get('left_hip'), rh = p.get('right_hip');
  // The hips sit about half way down the line in the picture (0.45 to 0.54, for 3 m to 1.2 m away).
  const hipOff = lh && rh && feet !== null ? ((lh[1] + rh[1]) / 2 - (y + 0.49 * (feet - y))) / sw : null;
  return { lying, handsLow, ratio, legs: unseen.length === 0, unseen, sw, y, reach, wrists: lw && rw ? [lw[0], lw[1], rw[0], rw[1]] : null,
    feet: la && ra ? [(la[0] + ra[0]) / 2, (la[1] + ra[1]) / 2] : null, hipOff };
}

type Attempt = {
  /** Every reading of the attempt, for its half-way time. `raw` = before the filter. */
  path: { t: number; reach: number; raw: number }[];
  from: number; low: number; drop: number;
  frames: number; legs: number; up: number; kneeFrames: number;
  /** Signed sum of hip offsets, for the mean. */
  hip: number; hipN: number;
  hands: boolean; moved: boolean; told: boolean;
};

/**
 * One push-up set filmed from the front. Same shape as createSession (push / live / finish), so the match screen and the
 * test harness use either. The caller chooses it for BOT practice only.
 */
export function createFrontSession(aspect: number) {
  const C = FRONT_COUNT;
  const integrity = createIntegrity(pushup, aspect);
  const reps: RepEvent[] = [];
  let smoothReach = oneEuro(), smoothY = oneEuro();
  let t0: number | null = null;
  let top: number | null = null; // reach at the top (highest steady reading since in position)
  let topY = 0; // the shoulders' height at the last top
  let width: number | null = null, widthT = 0, topWidth = 0; // shoulder width in the picture, smoothed: now, and at the last top
  let hold: { t: number; reach: number; y: number }[] = []; // recent readings at the top
  let hands: FrontFrame['wrists'] = null; // where the hands were at the last top
  let feet: FrontFrame['feet'] = null; // ...and the feet
  let atTop = 0; // last frame still at the top
  let tryNow: Attempt | null = null;
  let lastEnd: number | null = null;
  let trouble: IntegrityEvent | null = null; // a camera problem that is still going on
  let taint: IntegrityEvent | null = null; // ...or happened during this attempt
  const lastSeen = new Map<Joint, number>();
  const lastHand = new Map<Joint, { t: number; l: NonNullable<Frame['j'][Joint]> }>();
  let lyingAt: number | null = null, seenAt: number | null = null; // last frame seen lying / with a usable reading
  let legsAt: number | null = null, legsSince: number | null = null, legsHidden = false;
  let downSince: number | null = null, upSince: number | null = null, kneesDown = false;
  let sideSince: number | null = null;
  let pauseClock = NO_PAUSE;
  let state: Live = { count: 0, valid: 0, formPct: null, phase: 'waiting', banner: null, sideHint: null, countingPaused: false, legsHidden: null, badParts: [],
    facingCamera: false, lastRep: null, level: 'good', view: 'front', tip: null, mode: 'normal', inPosition: false, armed: false, debug: {} };

  /** The hands stay on the floor in a push-up: one missing for a blink is where it was. Longer = really not seen. */
  const withHands = (frame: Frame): Frame => {
    const p = poseView(frame);
    const j = { ...frame.j };
    for (const w of ['left_wrist', 'right_wrist'] as const) {
      const seen = p.get(w) ? frame.j[w] : undefined, last = lastHand.get(w);
      if (seen) lastHand.set(w, { t: frame.t, l: seen });
      else if (last && frame.t - last.t <= C.BLINK_MS) j[w] = last.l;
    }
    return { t: frame.t, j };
  };
  const reset = () => { top = null; width = null; hold = []; hands = null; feet = null; tryNow = null; smoothReach = oneEuro(); smoothY = oneEuro(); };
  const record = (t: number, reason: string | null, a: Attempt): RepEvent => {
    const rep: RepEvent = { rep_no: reps.length + 1, valid: reason === null, reason, form_score: reason === null ? 1 : 0.5,
      angles: { front_reach_min: Math.round((a.low / (top ?? 1)) * 100) / 100, front_drop: Math.round(a.drop * 100) / 100 },
      at_ms: Math.max(0, Math.round(t - (t0 ?? t))) };
    reps.push(rep);
    return rep;
  };
  /**
   * How long the shoulders were in the lower half of the rep. Timed there, not from the top, because the movement near the
   * top is slow and small: a little noise moves "left the top" by 100 ms or more, and a bounce would pass as a rep.
   */
  const lowHalfOf = (path: { t: number; reach: number }[]) => {
    const mid = (top! + Math.min(...path.map((s) => s.reach))) / 2;
    const under = path.map((s) => s.reach < mid);
    const i = under.indexOf(true), k = under.lastIndexOf(true);
    if (i < 0) return 0;
    // The exact moment between two frames (a slow phone has 70 ms between them).
    const cross = (p: { t: number; reach: number }, q: { t: number; reach: number }) => p.t + ((q.t - p.t) * (p.reach - mid)) / (p.reach - q.reach);
    const close = (p: { t: number }, q: { t: number }) => q.t - p.t <= C.CROSS_MS;
    const from = i > 0 && close(path[i - 1], path[i]) ? cross(path[i - 1], path[i]) : path[i].t;
    const to = k + 1 < path.length && close(path[k], path[k + 1]) ? cross(path[k], path[k + 1]) : path[k].t;
    return to - from;
  };
  /** Readings missing: the filter lags behind and a bounce looks longer, so the unfiltered time counts if it is shorter. */
  const lowHalfMs = (a: Attempt) => {
    const smooth = lowHalfOf(a.path);
    const gaps = a.path.some((s, i) => i > 0 && s.t - a.path[i - 1].t >= C.CROSS_MS - 1);
    return gaps ? Math.min(smooth, lowHalfOf(a.path.map(({ t, raw }) => ({ t, reach: raw })))) : smooth;
  };
  /** The body was not read for so long, between the first and the last moment in the lower half, that anything could have happened. */
  const blindLow = (a: Attempt) => {
    const under = a.path.map((s) => s.reach < (top! + a.low) / 2);
    const from = under.indexOf(true), to = under.lastIndexOf(true) + 1;
    return a.path.some((s, i) => i > 0 && i >= from && i <= to && s.t - a.path[i - 1].t >= C.LOW_GAP_MS);
  };
  /** Down again before coming all the way up: two bounces run together, not one long rep. */
  const dippedTwice = (a: Attempt) => {
    const range = top! - a.low;
    let up = false, dips = 0;
    for (const s of a.path) {
      if (s.reach < a.low + range * 0.4) { if (!dips || up) dips++; up = false; }
      else if (s.reach > a.low + range * 0.6) up = true;
    }
    return dips > 1;
  };
  /** Why the attempt that just ended is not a rep, most useful reason first; null = it counts. */
  const judge = (a: Attempt, t: number): string | null => {
    if (taint) return INTEGRITY_REASONS[taint];
    if (a.legs < a.frames * C.LEGS_SHARE) return FRONT_LEGS;
    if (a.up < a.kneeFrames * C.KNEES_SHARE || !a.kneeFrames) return FRONT_KNEES_UNSURE;
    if (a.hands) return FRONT_HANDS;
    if (a.moved || !a.hipN || Math.abs(a.hip / a.hipN) > C.HIP_LINE) return FRONT_BODY;
    if (a.low > C.DEEP * top! || a.drop < C.DROP) return FRONT_SHALLOW;
    if (blindLow(a)) return INTEGRITY_REASONS.low_confidence;
    if (dippedTwice(a)) return FRONT_TOP;
    if (lowHalfMs(a) < C.LOW_HALF * MIN_REP_MS || t - a.from < MIN_OWN_REP_MS || (lastEnd !== null && t - lastEnd < MIN_REP_MS)) return TOO_FAST;
    return null;
  };

  return {
    get live() { return state; },
    push(frame: Frame): Live {
      const t = frame.t;
      t0 ??= t;
      const event = integrity.push(frame);
      if (event) trouble = taint = event;
      const r = readFront(withHands(frame), aspect);
      if (r) for (const j of LEGS) if (!r.unseen.includes(j)) lastSeen.set(j, t);
      const legsSeen = r !== null && LEGS.every((j) => lastSeen.has(j) && t - lastSeen.get(j)! <= C.BLINK_MS);
      let done: RepEvent | null = null;

      // Legs: hidden for a moment = say so and count nothing; seen again for as long before it clears (no flicker).
      if (legsSeen) { legsAt = t; legsSince ??= t; if (t - legsSince >= FRONT.UNSEEN_MS) legsHidden = false; }
      else if (r) { legsAt ??= t; if (t - legsAt >= C.BLIND_MS) legsSince = null; if (t - legsAt >= FRONT.UNSEEN_MS) legsHidden = true; }
      const side = r !== null && r.ratio !== null && r.ratio < FACING_LIMIT;
      if (side) sideSince ??= t; else if (r?.ratio != null) sideSince = null;
      const sideways = sideSince !== null && t - sideSince >= FACING_GATE_MS;

      // Knees: a steady reading either way (front.ts has the geometry).
      const knees = r?.legs ? frontKnees(poseView(frame)) : null;
      if (knees === 'down') { upSince = null; downSince ??= t; if (t - downSince >= FRONT.KNEE_MS) kneesDown = true; }
      else if (knees === 'up') { downSince = null; upSince ??= t; if (t - upSince >= FRONT.KNEE_MS) kneesDown = false; }
      if (legsHidden || (r && !r.lying)) { kneesDown = false; downSince = null; }

      // A hip missing for a blink (the torso can't be measured) doesn't lose the frame: the arms are what is counted.
      if (r?.lying) lyingAt = t;
      const inPos = r !== null && Number.isFinite(r.reach) && (r.lying || (r.ratio === null && r.handsLow && lyingAt !== null && t - lyingAt <= C.BLINK_MS));
      if (inPos) seenAt = t;
      if (legsHidden || sideways || seenAt === null || t - seenAt > C.BLIND_MS) reset();
      else if (inPos) {
        const reach = smoothReach(r.reach * C.SCALE, t) / C.SCALE, y = smoothY(r.y * C.SCALE, t) / C.SCALE;
        // The body does not grow or shrink within a rep: a slow mean, or its noise would move the shoulders' height too.
        width = width === null ? r.sw : width + (1 - Math.exp(-(t - widthT) / C.WIDTH_MS)) * (r.sw - width);
        widthT = t;
        if (!tryNow) {
          // The top: a steady stretch of ARM_MS. Only ever goes up while in position, so a low start never makes depth easier.
          hold.push({ t, reach, y });
          while (hold.length && t - hold[0].t > C.ARM_MS + 100) hold.shift();
          if (t - hold[0].t >= C.ARM_MS) {
            const lo = Math.min(...hold.map((h) => h.reach)), hi = Math.max(...hold.map((h) => h.reach));
            const mid = (lo + hi) / 2;
            if ((hi - lo) / mid <= C.STEADY && (top === null || mid > top)) top = mid;
          }
          if (top !== null) {
            if (reach >= C.AT_TOP * top) { atTop = t; topY = y; topWidth = width; hands = r.wrists; feet = r.feet ?? feet; if (!integrity.troubled && !event) trouble = null; taint = trouble; }
            if (reach < C.LEAVE * top && hands) tryNow = { path: [], from: atTop, low: reach, drop: 0, frames: 0, legs: 0, up: 0, kneeFrames: 0, hip: 0, hipN: 0, hands: false, moved: false, told: false };
          }
        }
        if (tryNow && top !== null) {
          const a = tryNow;
          a.low = Math.min(a.low, reach);
          a.drop = Math.max(a.drop, (y - topY) / width);
          a.frames++;
          a.path.push({ t, reach, raw: r.reach });
          if (legsSeen) a.legs++;
          if (r.legs) { a.kneeFrames++; if (knees === 'up') a.up++; }
          if (r.hipOff !== null) { a.hip += r.hipOff; a.hipN++; }
          const w = r.wrists!;
          if (Math.max(Math.hypot(w[0] - hands![0], w[1] - hands![1]), Math.hypot(w[2] - hands![2], w[3] - hands![3])) > C.HANDS_MOVE * r.sw) a.hands = true;
          if (r.feet && feet && Math.hypot(r.feet[0] - feet[0], r.feet[1] - feet[1]) > C.FEET_MOVE * r.sw) a.moved = true;
          if (Math.abs(width / topWidth - 1) > C.SIZE) a.moved = true;
          // On the knees: told at once, on the way down; the rest of this attempt says nothing more.
          if (kneesDown && !a.told && a.low < C.TRY * top) { a.told = true; done = record(t, KNEES_ON_FLOOR, a); }
          if (reach >= C.BACK * top) {
            // Lifting up too little to be an attempt: silent. Everything else is judged once, here.
            if (!a.told && a.low < C.TRY * top) {
              const why = judge(a, t);
              done = record(t, why, a);
            }
            if (a.low < C.TRY * top) { lastEnd = t; taint = trouble; }
            tryNow = null; hold = []; atTop = t; topY = y; topWidth = width; hands = r.wrists; feet = r.feet ?? feet;
          } else if (t - a.from > C.MAX_MS) reset();
        }
      }

      const paused = legsHidden || sideways;
      pauseClock = stepPauseClock(pauseClock, t, paused);
      const down = kneesDown && !paused;
      const camera = integrity.troubled ? INTEGRITY_REASONS[integrity.troubled] : null;
      const valid = reps.filter((x) => x.valid).length;
      state = {
        ...state,
        count: reps.length, valid,
        formPct: reps.length ? Math.round((reps.reduce((s, x) => s + x.form_score, 0) / reps.length) * 100) : null,
        phase: top === null ? 'waiting' : !tryNow ? 'up' : tryNow.low <= C.DEEP * top ? 'goingUp' : 'goingDown',
        // Hidden legs have their own line: never also "body out of frame", which says the same less clearly.
        banner: down ? KNEES_ON_FLOOR : legsHidden || sideways ? null : camera,
        sideHint: sideways && t - sideSince! < FACING_GATE_MS + FACING_HINT_MS ? FRONT_FACE : null,
        countingPaused: paused,
        legsHidden: legsHidden ? FRONT_LEGS : null,
        badParts: down ? ['knee'] : [],
        facingCamera: r?.ratio != null && r.ratio >= FACING_LIMIT,
        lastRep: done ?? state.lastRep,
        level: down ? 'bad' : paused || camera ? 'warn' : 'good',
        inPosition: top !== null, armed: top !== null,
        debug: { reach: r && Number.isFinite(r.reach) ? Math.round(r.reach * 100) / 100 : null, top: top === null ? null : Math.round(top * 100) / 100, knees, legs: legsSeen },
      };
      return state;
    },
    /** Ends the set. A rep in progress is dropped (not judged). */
    finish(): SetResult {
      return { reps: [...reps], flags: integrity.flags, warning: null, unverified: null, cues: [], approximate: false, pausedMs: Math.round(pauseClock.ms) };
    },
  };
}
