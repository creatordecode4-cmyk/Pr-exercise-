// Close mode: the phone lies on the floor close in front of the face, looking up (real videos, Dec 2026). Only the
// head and shoulders are in view: no hips, often no elbows, so the elbow angle can't be read. Reps are counted from
// how much BIGGER the face and shoulders look (they come closer to the lens on the way down), against a baseline
// taken at the top with the arms straight, plus the nose moving. Best effort; thresholds in config.ts (CLOSE).
import { dist, oneEuro } from '../geometry.ts';
import type { Frame, RepEvent } from '../types.ts';
import { MIN_REP_MS, TOO_FAST } from '../engine.ts';
import { SUPPORT } from './config.ts';

const C = SUPPORT.CLOSE;
const U = SUPPORT.UPPER;

export const CLOSE_TIP = 'For the most accurate count, put the phone 1.5 to 2 m away so your whole body is in view.';
export const TOO_CLOSE = 'Move the phone back to about 2 m so your whole body is in view (or lay it flat 1.5 m away).';
/** Tip on every close-mode rep: it counts, but depth and body line were not seen. */
export const CLOSE_REP_TIP = 'Close mode, depth not checked: counted from your face and shoulders';
/** Upper-body view (phone ahead, hips and legs out of the picture): the live tip and the rep tips. */
export const UPPER_TIP = 'Depth is estimated in this view';
export const UPPER_REP_TIP = 'Upper-body view, depth estimated: counted from your head and shoulders';
export const UPPER_SHALLOW_TIP = 'Maybe not deep enough: depth is estimated in this view, try going a little lower';
/**
 * Full push-ups in the close / upper-body view: the legs are out of the picture, so a knee push-up can't be told from
 * a full one. Said honestly, live and on the result (the set is labelled, not rejected: nothing is invented).
 */
export const LEGS_UNVERIFIED_TIP = 'Legs not visible: knee push-ups cannot be detected in this view. For an exact check put the phone about 2 m away.';
export const UNVERIFIED_VIEW = 'Unverified view: legs not visible';
/** Upper-body view with no steady top yet: a calm instruction, not an error. */
export const HOLD_TOP = 'Hold the top position still for a second so counting can start';

type Sizes = {
  eye: number | null; shoulders: number | null;
  /** Longer upper arm (shoulder to elbow): the body scale when side-on (shoulders overlap). */
  arm: number | null;
  noseY: number | null;
  /** Shoulder midpoint height (or the one seen shoulder). */
  shY: number | null;
};

const ok = (l: readonly number[] | undefined): l is readonly number[] => !!l && l[3] >= 0.5;
const d2 = (a: readonly number[], b: readonly number[]) => dist([a[0], a[1], 0], [b[0], b[1], 0]);

/** Face and shoulder size and height in the picture (image heights), from a frame of genuinely seen points. */
export function closeSizes(f: Frame): Sizes {
  const pair = (a: 'left_eye' | 'left_shoulder', b: 'right_eye' | 'right_shoulder') => {
    const l = f.j[a], r = f.j[b];
    return ok(l) && ok(r) ? d2(l, r) : null;
  };
  const arms = (['left', 'right'] as const).map((s) => {
    const sh = f.j[`${s}_shoulder`], el = f.j[`${s}_elbow`];
    return ok(sh) && ok(el) ? d2(sh, el) : null;
  }).filter((v): v is number => v !== null);
  const shs = [f.j.left_shoulder, f.j.right_shoulder].filter((l): l is NonNullable<typeof l> => ok(l));
  const n = f.j.nose;
  return {
    eye: pair('left_eye', 'right_eye'),
    shoulders: pair('left_shoulder', 'right_shoulder'),
    arm: arms.length ? Math.max(...arms) : null,
    noseY: ok(n) ? n[1] : null,
    shY: shs.length ? shs.reduce((a, l) => a + l[1], 0) / shs.length : null,
  };
}

/** The close view: hips not seen (`f` is genuinely-seen points only) and the face or shoulders big in the picture. */
export function looksClose(f: Frame): boolean {
  if (f.j.left_hip || f.j.right_hip) return false;
  const s = closeSizes(f);
  return (s.eye ?? 0) >= C.EYE_DIST || (s.shoulders ?? 0) >= C.SHOULDER_WIDTH;
}

const spread = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const med = s[Math.floor(s.length / 2)];
  return med > 0 ? (s[s.length - 1] - s[0]) / med : Infinity;
};
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

export type ClosePhase = 'waiting' | 'up' | 'down';
/** close = phone under the face; upper = phone ahead, hips and legs out of the picture. Only the tips differ. */
export type ScaleView = 'close' | 'upper';

type Base = { eye: number | null; shoulders: number | null; arm: number | null; noseY: number | null; shY: number | null; noseScale: number; dropScale: number };

/**
 * One per stretch of close / upper-body view. Feed genuinely-seen frames; returns a rep when one completes.
 *
 * Two signals against a baseline taken while the person holds the top still:
 *   size  = face / shoulder size ratio (they come closer to the lens on the way down);
 *   drop  = how far the shoulders and nose moved in the picture, in body scales.
 * Down when either passes its threshold; back up only when BOTH are near the baseline again. One physical push-up
 * is one attempt: after an attempt ends, the next can only start from the top, and an attempt must last
 * UPPER.MIN_ATTEMPT_MS and move enough (the face / shoulders really moved).
 */
export function createCloseCounter(view: () => ScaleView = () => 'close') {
  const buf: Sizes[] = [];
  const times: number[] = [];
  let base: Base | null = null;
  let phase: ClosePhase = 'waiting';
  let peakR = 1, peakD = 0, noseMove = 0, lastEnd: number | null = null, ratioNow: number | null = null, dropNow: number | null = null, repNo = 0;
  let leftTop = 0; // last time the counter was at the top (an attempt's start)
  let prevDrop: number | null = null;
  let aboveRun = 0; // upper-body view: frames in a row clearly above the baseline
  const smoothR = oneEuro({ minCutoff: 1.5, beta: 0.5 });
  const smoothD = oneEuro({ minCutoff: 1.5, beta: 0.5 });

  const ratio = (s: Sizes): number | null => {
    if (!base) return null;
    const rs: number[] = [];
    if (s.eye !== null && base.eye) rs.push(s.eye / base.eye);
    if (s.shoulders !== null && base.shoulders) rs.push(s.shoulders / base.shoulders);
    return rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
  };
  const drop = (s: Sizes): number | null => {
    if (!base) return null;
    const ds: number[] = [];
    if (s.noseY !== null && base.noseY !== null) ds.push(s.noseY - base.noseY);
    if (s.shY !== null && base.shY !== null) ds.push(s.shY - base.shY);
    if (!ds.length) return null;
    const v = ds.reduce((a, b) => a + b, 0) / ds.length / base.dropScale;
    // Upper-body view: down in the picture is down (signed). Under the face the direction is unknown: any way.
    return view() === 'upper' ? v : Math.abs(v);
  };

  const tryBaseline = () => {
    const span = times.length ? times[times.length - 1] - times[0] : 0;
    if (buf.length < C.BASELINE_FRAMES && !(buf.length >= C.BASELINE_MIN_FRAMES && span >= C.BASELINE_MIN_MS)) return;
    const col = (k: 'eye' | 'shoulders' | 'arm') => buf.map((s) => s[k]);
    const steady = (xs: (number | null)[], lim: number) => xs.every((v) => v !== null) && spread(xs as number[]) <= lim;
    const eyes = col('eye'), sh = col('shoulders'), arm = col('arm');
    if (!steady(eyes, C.STABLE) && !steady(sh, C.STABLE) && !steady(arm, C.STABLE)) return;
    // The other sizes get a baseline too if seen in every frame and only a little noisier.
    const pick = (xs: (number | null)[]) => (steady(xs, C.SECOND_STABLE) ? median(xs as number[]) : null);
    const eye = pick(eyes), shoulders = pick(sh), armB = pick(arm);
    const noses = buf.map((s) => s.noseY).filter((v): v is number => v !== null);
    const shYs = buf.map((s) => s.shY).filter((v): v is number => v !== null);
    // Nose movement in eye distances (a fifth of the shoulder width is about one); drop in body scales: the
    // shoulder width, or the upper arm when side-on (shoulders overlap), or five eye distances.
    const dropScale = Math.max(shoulders ?? 0, armB ?? 0, (eye ?? 0) * 5);
    if (!(dropScale > 0)) return;
    base = {
      eye, shoulders, arm: armB,
      noseY: noses.length ? median(noses) : null, shY: shYs.length ? median(shYs) : null,
      noseScale: eye ?? (shoulders ?? dropScale) / 5, dropScale,
    };
    phase = 'up';
  };

  return {
    get phase() { return phase; },
    get hasBaseline() { return base !== null; },
    get ratio() { return ratioNow; },
    /** Smoothed drop from the top, in body scales (debug). */
    get drop() { return dropNow; },
    push(f: Frame): RepEvent | null {
      const s = closeSizes(f);
      if (!base) {
        if (s.eye === null && s.shoulders === null && s.arm === null) { buf.length = 0; times.length = 0; return null; }
        buf.push(s); times.push(f.t);
        if (buf.length > C.BASELINE_FRAMES) { buf.shift(); times.shift(); }
        tryBaseline();
        if (base) leftTop = f.t;
        return null;
      }
      const rawR = ratio(s), rawD = drop(s);
      // One-frame tracking glitches (blur, a re-detection): the face suddenly tiny, or a huge jump. Skipped.
      if (rawR !== null && rawR < C.GLITCH_LOW) return null;
      if (rawD !== null && prevDrop !== null && Math.abs(rawD - prevDrop) > U.DROP_GLITCH) { prevDrop = rawD; return null; }
      prevDrop = rawD;
      if (rawR === null && rawD === null) return null;
      const r = rawR === null ? null : smoothR(rawR, f.t);
      const d = rawD === null ? null : smoothD(rawD, f.t);
      ratioNow = r; dropNow = d;
      const nose = s.noseY !== null && base.noseY !== null ? Math.abs(s.noseY - base.noseY) / base.noseScale : null;
      const isDown = (r !== null && r >= 1 + C.DOWN) || (d !== null && d >= U.DROP_DOWN);
      const atTop = (r === null || r <= 1 + C.UP) && (d === null || d <= U.DROP_UP);

      if (phase === 'up') {
        // Upper-body view: clearly ABOVE the baseline = the baseline was taken mid-movement (the view switched on
        // during a rep). The real top is here: move the baseline up to it.
        aboveRun = rawD !== null && rawD < -U.DROP_UP && view() === 'upper' ? aboveRun + 1 : 0;
        if (aboveRun >= U.REBASE_FRAMES) {
          aboveRun = 0;
          if (s.noseY !== null && base.noseY !== null) base.noseY = s.noseY;
          if (s.shY !== null && base.shY !== null) base.shY = s.shY;
          prevDrop = 0;
          return null;
        }
        if (atTop) {
          leftTop = f.t;
          // At the top: follow slow drift (the person shifts a little between reps).
          const k = C.DRIFT;
          if (s.eye !== null && base.eye) base.eye += k * (s.eye - base.eye);
          if (s.shoulders !== null && base.shoulders) base.shoulders += k * (s.shoulders - base.shoulders);
          if (s.noseY !== null && base.noseY !== null) base.noseY += k * (s.noseY - base.noseY);
          if (s.shY !== null && base.shY !== null) base.shY += k * (s.shY - base.shY);
        }
        if (isDown) { phase = 'down'; peakR = r ?? 1; peakD = d ?? 0; noseMove = nose ?? 0; }
        return null;
      }
      // down: wait until back at the top (both signals). Only then can the next attempt start.
      if (r !== null) peakR = Math.max(peakR, r);
      if (d !== null) peakD = Math.max(peakD, d);
      if (nose !== null) noseMove = Math.max(noseMove, nose);
      if (!atTop) return null;
      phase = 'up';
      const started = leftTop;
      leftTop = f.t;
      // Not a push-up: too short to be real, or the face got bigger without the head moving (a lean).
      if (f.t - started < U.MIN_ATTEMPT_MS) return null;
      if (noseMove < C.NOSE_MOVE && peakD < U.DROP_DOWN) return null;
      repNo++;
      const fast = lastEnd !== null && f.t - lastEnd < MIN_REP_MS;
      lastEnd = f.t;
      const angles = { close_peak: Math.round(peakR * 1000) / 1000, close_drop: Math.round(peakD * 100) / 100, close_nose: Math.round(noseMove * 100) / 100 };
      if (fast) return { rep_no: repNo, valid: false, reason: TOO_FAST, form_score: 1, angles };
      if (view() === 'close') return { rep_no: repNo, valid: true, reason: CLOSE_REP_TIP, form_score: 1, angles };
      // Coarse depth from the size and the drop: never a rejection here, a tip and a lower form score.
      const deep = peakR - 1 >= U.DEEP_SCALE || peakD >= U.DEEP_DROP;
      return deep
        ? { rep_no: repNo, valid: true, reason: UPPER_REP_TIP, form_score: 1, angles }
        : { rep_no: repNo, valid: true, reason: UPPER_SHALLOW_TIP, form_score: 0.85, angles };
    },
  };
}
