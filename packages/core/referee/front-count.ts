// Counting push-ups from the FRONT (phone in front of your head): practice matches vs a BOT only. Ranked matches, live
// matches and every other set keep createSession (side-on), which this file does not touch.
//
// Counted from the shoulders, elbows and hands alone: on a real phone the legs are usually hidden behind the body. What
// they show without 3D is the shoulders coming down towards the hands. Three readings, all needed:
//   reach = shoulder-to-hand distance in the picture (shoulder widths), as a share of the same distance at the top. It is
//           the straight line across the elbow, so it stands for the elbow angle: 0.76 is an elbow of about 100°, the
//           side view's "deep enough".
//   drop  = the shoulders really moved down in the picture (shoulder widths), so lifting the hands is not a rep.
//   bend  = the shoulders came down towards the elbows too, so a wrongly guessed hand is not a rep.
// The top is strict: in position, arms straight, still. From there the hands are taken to stay where they were, so during
// a rep only the shoulders are read: a hand lost or jumping about at the bottom, or low hips that look like sitting, do not
// end the rep. Every attempt that ends without counting says why.
// A rep counts only if ALL hold: full depth, back at the top in position, not too fast (the same MIN_REP_MS rule), and
// the hands, the body line and the distance to the phone not far off (looser than ranked: practice only). The legs are used only when hips, knees and feet are all CLEARLY seen: then knees on the floor or a
// bent body line reject the rep. Not clearly seen = the pose model is guessing: the guess is ignored, and the rep counts
// with the label LEGS_NOT_CHECKED. UNTUNED: synthetic bodies only (tests/front-count.test.ts).
import { MIN_OWN_REP_MS, MIN_REP_MS, TOO_FAST } from './engine.ts';
import { NO_PAUSE, stepPauseClock } from './explain.ts';
import { pushup } from './exercises/pushup.ts';
import { FRONT, FRONT_BODY, FRONT_FACE, FRONT_HANDS, FRONT_SHALLOW, FRONT_STILL, FRONT_TOP, frontKnees, KNEES_ON_FLOOR, LEGS_NOT_CHECKED } from './front.ts';
import { ARMS, clearly, FRONT_COUNT, frontNeed, holdBlinks, metresAway, readFront, type FrontFrame, type FrontNeed } from './front-read.ts';
import { oneEuro, poseView } from './geometry.ts';
import { createIntegrity, INTEGRITY_REASONS, type IntegrityEvent } from './integrity.ts';
import { FACING_GATE_MS, FACING_HINT_MS, type Live, type SetResult } from './session.ts';
import type { Frame, RepEvent } from './types.ts';

/** What the front view adds to Live. `missing`: nothing can be counted now, and exactly why (shown and spoken). */
export type FrontLive = Live & { missing: FrontNeed | null };

type Attempt = {
  /** Every reading of the attempt, for its half-way time. `raw` = before the filter. */
  path: { t: number; reach: number; raw: number }[];
  from: number; low: number; drop: number;
  /** Frames: all, elbows seen, both legs clearly seen, knees clearly up / down (one leg is enough), and both knees clearly seen (feet or not). */
  frames: number; elbows: number; legs: number; up: number; down: number; knees: number;
  /** Shoulder-to-elbow height at its smallest, readings of it near the bottom, and the knees' height near the bottom (sum and frames). */
  bend: number; bendLow: number; kneeSum: number; kneeLow: number;
  /** Shoulder width while low (sum and frames), for the mean. */
  wide: number; wideN: number;
  /** Readings of the hips, and in how many they were far off the body line (a mean would let a few bad guesses decide). */
  hipN: number; hipOff: number;
  /** Readings of the hands / feet, and in how many they were away from where they were at the top. */
  handsN: number; handsAway: number; feetN: number; feetAway: number;
  /** The shoulders' size changed far too much / knees on the floor already said. */
  moved: boolean; told: boolean;
  /** Arms straight in position since (ms), whatever the hands' place. */
  settled: number | null;
};

/**
 * One push-up set filmed from the front. Same shape as createSession (push / live / finish), so the match screen and the
 * test harness use either. The caller chooses it for BOT practice only.
 */
export function createFrontSession(aspect: number) {
  const C = FRONT_COUNT;
  // The arms only: hips, legs and the face may be out of the picture.
  const integrity = createIntegrity({ ...pushup, joints: [...ARMS] }, aspect, { nose: false });
  const reps: RepEvent[] = [];
  let smoothReach = oneEuro(), smoothY = oneEuro();
  let t0: number | null = null;
  let top: number | null = null; // reach at the top (highest steady reading since in position)
  let topY = 0; // the shoulders' height at the last top
  let width: number | null = null, widthT = 0, topWidth = 0; // shoulder width in the picture, smoothed: now, and at the last top
  let home: { y: number; width: number } | null = null; // the place the top was found in: somewhere else = got up or moved
  let hold: { t: number; reach: number; y: number }[] = []; // recent readings at the top
  let hands: FrontFrame['wrists'] = null; // where the hands are at the top (a slow mean: one bad reading must not move them)
  let feet: FrontFrame['feet'] = null, kneeTop: number | null = null, bendTop = NaN; // ...the feet, the knees' height and the elbows
  let atTop = 0; // last frame still at the top
  let tryNow: Attempt | null = null;
  let lastEnd: number | null = null;
  let trouble: IntegrityEvent | null = null; // a camera problem that is still going on
  let taint: IntegrityEvent | null = null; // ...or happened during this attempt
  let seenAt: number | null = null, uprightAt: number | null = null; // last usable frame / last one clearly standing or sitting
  let shouldersAt = 0; // last frame with the shoulders seen
  let legsAt: number | null = null; // last frame with the legs clearly seen
  const steady = holdBlinks();
  let recent: Frame[] = []; // for `missing`
  let okAt: number | null = null, missing: FrontLive['missing'] = null, missSince: number | null = null;
  let downSince: number | null = null, upSince: number | null = null, kneesDown = false;
  let sideSince: number | null = null;
  let pauseClock = NO_PAUSE;
  let state: FrontLive = { missing: null, count: 0, valid: 0, formPct: null, phase: 'waiting', banner: null, sideHint: null, countingPaused: false, legsHidden: null, badParts: [],
    facingCamera: false, lastRep: null, level: 'good', view: 'front', tip: null, mode: 'normal', inPosition: false, armed: false, debug: {} };

  const reset = () => { top = null; home = null; width = null; hold = []; hands = null; feet = null; kneeTop = null; bendTop = NaN; tryNow = null; smoothReach = oneEuro(); smoothY = oneEuro(); };
  /** Where the feet, knees and elbows are at the top, to compare with during the next rep. Knees and elbows: a slow mean. */
  const rest = (r: FrontFrame) => {
    const mean = (was: number | null, v: number) => (was === null || Number.isNaN(was) ? v : was + 0.3 * (v - was));
    feet = r.feet ?? feet;
    if (r.wrists) hands = (hands ? r.wrists.map((v, i) => mean(hands![i], v)) : r.wrists) as NonNullable<FrontFrame['wrists']>;
    if (r.knees !== null) kneeTop = mean(kneeTop, r.knees);
    if (!Number.isNaN(r.bend)) bendTop = mean(bendTop, r.bend);
  };
  const awayFromHome = (y: number) => home !== null && (Math.abs(y - home.y) / home.width > C.BACK_Y || Math.abs(width! / home.width - 1) > C.BACK_SIZE
    || Math.abs(metresAway(width!) - metresAway(home.width)) > C.BACK_M);
  const record = (t: number, a: Attempt, valid: boolean, reason: string | null): RepEvent => {
    const rep: RepEvent = { rep_no: reps.length + 1, valid, reason, form_score: valid ? 1 : 0.5,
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
    const low = Math.min(...a.path.map((s) => s.raw)), bottom = low + C.BOTTOM * (top! - low);
    return a.path.some((s, i) => {
      if (i < 1 || i < from || i > to) return false;
      const was = a.path[i - 1], gap = s.t - was.t;
      return gap >= C.LOW_GAP_MS && !(gap <= C.BOTTOM_GAP_MS && was.raw <= bottom && s.raw <= bottom);
    });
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
  /** Knees clearly seen all through, feet not (behind the knees): straight legs move the knees down, knees on the floor stay. */
  const kneesStill = (a: Attempt) => a.knees >= C.LEGS_SOME * a.frames && a.kneeLow > 0 && kneeTop !== null
    && (a.kneeSum / a.kneeLow - kneeTop) / a.drop / width! < C.KNEE_STILL;
  /** The shoulders moved back from the phone, or towards it, while low (the mean, or noise far away would look like it). */
  const swayed = (a: Attempt) => {
    if (!a.wideN) return false;
    const near = metresAway(topWidth), size = a.wide / a.wideN / topWidth;
    return size < near / (near + C.SWAY_M) || size > near / (near - C.SWAY_M);
  };
  /** Knees and body line were really checked in this rep. */
  const legsChecked = (a: Attempt) => a.legs >= C.LEGS_SHARE * a.frames && a.up >= C.KNEES_SHARE * a.legs;
  /** Why the attempt that just ended is not a rep, most useful reason first; null = it counts. */
  const judge = (a: Attempt, t: number): string | null => {
    if (taint) return INTEGRITY_REASONS[taint];
    if (a.down + a.up >= C.KNEE_READS ? a.down >= C.DOWN_SHARE * (a.down + a.up) : kneesStill(a)) return KNEES_ON_FLOOR;
    // The mean place of the hands: in poor light single readings can look far enough apart when they rest on the knees.
    if (a.handsAway > C.MOVED_SHARE * a.handsN || Math.hypot(hands![2] - hands![0], hands![3] - hands![1]) < C.APART * topWidth) return FRONT_HANDS;
    if (a.moved || a.feetAway > C.MOVED_SHARE * a.feetN || swayed(a) || (a.hipN >= C.HIP_READS && a.hipOff > C.MOVED_SHARE * a.hipN)) return FRONT_BODY;
    if (blindLow(a) || a.elbows < C.ELBOWS_SHARE * a.frames) return INTEGRITY_REASONS.low_confidence;
    // Elbows out of the picture at the bottom: the shoulders decide.
    if (a.low > C.DEEP * top! || a.drop < C.DROP || (a.bendLow > 0 && a.bend > C.BEND * bendTop)) return FRONT_SHALLOW;
    if (dippedTwice(a)) return FRONT_TOP;
    if (lowHalfMs(a) < C.LOW_HALF * MIN_REP_MS || t - a.from < MIN_OWN_REP_MS || (lastEnd !== null && t - lastEnd < MIN_REP_MS)) return TOO_FAST;
    return null;
  };

  return {
    get live(): FrontLive { return state; },
    push(frame: Frame): FrontLive {
      const t = frame.t;
      t0 ??= t;
      const event = integrity.push(frame);
      // A hand out of the picture during a rep is no trouble: the shoulders are enough.
      if (event && event !== 'out_of_frame') trouble = taint = event;
      const held = steady(frame);
      const r = readFront(held, aspect);
      if (r?.legs) legsAt = t;
      let done: RepEvent | null = null;

      // During a rep a badly read hand makes the arms look long: only narrow shoulders say "turned away" then.
      if (tryNow && r ? r.sw < C.TURN_SIZE * topWidth : r?.turned) sideSince ??= t; else if (r && (tryNow || Number.isFinite(r.reach))) sideSince = null;
      const sideways = sideSince !== null && t - sideSince >= FACING_GATE_MS;

      // Knees: a steady reading either way (front.ts has the geometry), only from clearly seen legs.
      const knees = frontKnees(clearly(held, poseView(held), aspect));
      if (knees === 'down') { upSince = null; downSince ??= t; if (t - downSince >= FRONT.KNEE_MS) kneesDown = true; }
      else if (knees === 'up') { downSince = null; upSince ??= t; if (t - upSince >= FRONT.KNEE_MS) kneesDown = false; }
      if ((legsAt !== null && t - legsAt > FRONT.UNSEEN_MS) || (r && !r.lying && !tryNow)) { kneesDown = false; downSince = null; }

      // Clearly standing or sitting a moment ago: legs flickering out of sight don't turn that into a push-up.
      // Low hips at the bottom of a rep look the same (legs not seen): forgotten once the rep is over, or a short rest would lose the next one.
      if (r?.upright && (!tryNow || r.legs)) uprightAt = t;
      const inPos = r !== null && r.lying && !(uprightAt !== null && t - uprightAt <= C.BLIND_MS);
      if (inPos) seenAt = t;
      // At the top the whole position is needed. During a rep, and going into one, the shoulders are.
      const going = r !== null && hands !== null && (tryNow !== null || t - atTop <= C.BLIND_MS);
      if (r) shouldersAt = t;
      const lost = tryNow !== null && t - shouldersAt > C.LOST_MS;
      if (sideways || lost || (!tryNow && (seenAt === null || t - seenAt > C.BLIND_MS))) {
        if (tryNow && !tryNow.told && tryNow.low < C.TRY * top!) { done = record(t, tryNow, false, lost ? INTEGRITY_REASONS.low_confidence : FRONT_FACE); lastEnd = t; }
        reset();
      } else if (r && (inPos || going)) {
        // The body does not grow or shrink within a rep: a slow mean, or its noise would move the shoulders' height too.
        width = width === null ? r.sw : width + (1 - Math.exp(-(t - widthT) / C.WIDTH_MS)) * (r.sw - width);
        widthT = t;
        // Over the steady width: far away the noise in one frame's width is as big as a rep. To where the hands ARE on the floor, once known.
        const raw = (hands ? (Math.hypot(r.left[0] - hands[0], r.left[1] - hands[1]) + Math.hypot(r.right[0] - hands[2], r.right[1] - hands[3])) / 2 : r.reach * r.sw) / width;
        const reach = smoothReach(raw * C.SCALE, t) / C.SCALE, y = smoothY(r.y * C.SCALE, t) / C.SCALE;
        if (!tryNow) {
          // The top: a steady stretch of ARM_MS. Only ever goes up while in position, so a low start never makes depth easier.
          hold.push({ t, reach, y });
          while (hold.length && t - hold[0].t > C.ARM_MS + 100) hold.shift();
          if (t - hold[0].t >= C.ARM_MS && inPos && r.atTop) {
            const lo = Math.min(...hold.map((h) => h.reach)), hi = Math.max(...hold.map((h) => h.reach));
            const mid = (lo + hi) / 2;
            if ((hi - lo) / mid <= C.STEADY && (top === null || mid > top)) { top = mid; home ??= { y, width }; }
          }
          if (top !== null && awayFromHome(y)) reset();
          if (top !== null && width !== null) {
            if (inPos && reach >= C.AT_TOP * top) { atTop = t; topY = y; topWidth = width; rest(r); if (!integrity.troubled && !event) trouble = null; taint = trouble; }
            if (reach < C.LEAVE * top && hands) tryNow = { path: [], from: atTop, low: reach, drop: 0, frames: 0, elbows: 0, legs: 0, up: 0, down: 0, knees: 0, bend: Infinity, bendLow: 0, kneeSum: 0, kneeLow: 0, wide: 0, wideN: 0, hipN: 0, hipOff: 0, handsN: 0, handsAway: 0, feetN: 0, feetAway: 0, moved: false, told: false, settled: null };
          }
        }
        if (tryNow && top !== null) {
          const a = tryNow;
          a.low = Math.min(a.low, reach);
          a.drop = Math.max(a.drop, (y - topY) / width);
          a.frames++;
          a.path.push({ t, reach, raw });
          if (!Number.isNaN(r.bend)) { a.elbows++; a.bend = Math.min(a.bend, r.bend); if (reach < (C.DEEP + 0.06) * top) a.bendLow++; }
          if (r.legs) a.legs++;
          if (knees === 'up') a.up++; else if (knees === 'down') a.down++;
          if (r.knees !== null) { a.knees++; if (reach < (C.DEEP + 0.06) * top) { a.kneeSum += r.knees; a.kneeLow++; } }
          if (r.hipOff !== null) { a.hipN++; if (Math.abs(r.hipOff) > C.HIP_LINE) a.hipOff++; }
          if (r.wrists) {
            const w = r.wrists;
            a.handsN++;
            if (Math.max(Math.hypot(w[0] - hands![0], w[1] - hands![1]), Math.hypot(w[2] - hands![2], w[3] - hands![3])) > C.HANDS_MOVE * topWidth) a.handsAway++;
          }
          if (r.feet && feet) { a.feetN++; if (Math.hypot(r.feet[0] - feet[0], r.feet[1] - feet[1]) > C.FEET_MOVE * topWidth) a.feetAway++; }
          if (Math.abs(width / topWidth - 1) > Math.max(C.SIZE, C.SIZE_NEAR * topWidth)) a.moved = true;
          if (reach < (C.DEEP + 0.06) * top) { a.wide += r.sw; a.wideN++; }
          // On the knees: told at once, on the way down; the rest of this attempt says nothing more.
          if (kneesDown && !a.told && a.low < C.TRY * top) { a.told = true; done = record(t, a, false, KNEES_ON_FLOOR); }
          // Back at the top: in position again, hands where they were, or arms straight with the hands put down somewhere else.
          a.settled = inPos && r.atTop && (r.reach * r.sw) / width >= C.BACK * top ? a.settled ?? t : null;
          const moved = a.settled !== null && t - a.settled >= C.SETTLE_MS;
          if (r.lying && (reach >= C.BACK * top || moved)) {
            const away = awayFromHome(y);
            if (away) a.moved = true;
            // Lifting up too little to be an attempt: silent. Everything else is judged once, here.
            if (!a.told && a.low < C.TRY * top) {
              const why = judge(a, t);
              done = record(t, a, why === null, why ?? (legsChecked(a) ? null : LEGS_NOT_CHECKED));
            }
            if (a.low < C.TRY * top) { lastEnd = t; taint = trouble; }
            if (moved) hands = r.wrists;
            if (away) reset(); // up, sitting or somewhere else: a new still top first
            else { tryNow = null; hold = []; atTop = t; topY = y; topWidth = width; if (a.low < C.TRY * top) home = { y, width }; rest(r); } // small moves must not shift it bit by bit
          } else if (t - a.from > C.MAX_MS) {
            if (!a.told && a.low <= C.DEEP * top && a.drop >= C.DROP) { done = record(t, a, false, FRONT_TOP); lastEnd = t; }
            reset();
          }
        }
      }

      // Never wait silently: what stops the counting, in words. At once it could be a blink or a rest between reps.
      recent.push(held);
      while (t - recent[0].t > C.BLIND_MS) recent.shift();
      const inPlay = !sideways && top !== null && (tryNow ? shouldersAt === t : seenAt === t);
      if (inPlay && (tryNow || !Number.isNaN(r!.bend))) { okAt = t; missSince = null; missing = null; }
      else {
        okAt ??= t;
        const need = frontNeed(recent, aspect);
        // An elbow hidden for part of a rep is normal: only a long wait is said.
        const cut = !inPlay && need !== null && (need.id === 'back' || need.id === 'arms');
        missSince = cut ? missSince ?? t : null;
        missing = t - okAt >= C.SAY_MS || (cut && t - missSince! >= C.SAY_CLOSE_MS) ? need ?? { id: 'hold', text: FRONT_STILL } : null;
      }

      const paused = sideways || missing !== null;
      pauseClock = stepPauseClock(pauseClock, t, paused);
      const down = kneesDown && !paused;
      const camera = integrity.troubled === 'low_confidence' ? INTEGRITY_REASONS.low_confidence : null;
      const valid = reps.filter((x) => x.valid).length;
      state = {
        ...state,
        count: reps.length, valid,
        formPct: reps.length ? Math.round((reps.reduce((s, x) => s + x.form_score, 0) / reps.length) * 100) : null,
        phase: top === null ? 'waiting' : !tryNow ? 'up' : tryNow.low <= C.DEEP * top ? 'goingUp' : 'goingDown',
        // An arm out of the picture has its own line (missing).
        banner: down ? KNEES_ON_FLOOR : paused ? null : camera,
        sideHint: sideways && t - sideSince! < FACING_GATE_MS + FACING_HINT_MS ? FRONT_FACE : null,
        countingPaused: paused,
        missing,
        badParts: down ? ['knee'] : [],
        facingCamera: r !== null && !r.turned,
        lastRep: done ?? state.lastRep,
        level: down ? 'bad' : paused || camera ? 'warn' : 'good',
        inPosition: top !== null, armed: top !== null,
        debug: { reach: r && Number.isFinite(r.reach) ? Math.round(r.reach * 100) / 100 : null, top: top === null ? null : Math.round(top * 100) / 100, knees, legs: r?.legs ?? false },
      };
      return state;
    },
    /** Ends the set. A rep in progress is dropped (not judged). */
    finish(): SetResult {
      return { reps: [...reps], flags: integrity.flags, warning: null, unverified: null, cues: [], approximate: reps.some((x) => x.valid && x.reason === LEGS_NOT_CHECKED), pausedMs: Math.round(pauseClock.ms) };
    },
  };
}
