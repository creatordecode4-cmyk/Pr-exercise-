// Close mode: the phone lies on the floor close in front of the face, looking up (real videos, Dec 2026). Only the
// head and shoulders are in view: no hips, often no elbows, so the elbow angle can't be read. Reps are counted from
// how much BIGGER the face and shoulders look (they come closer to the lens on the way down), against a baseline
// taken at the top with the arms straight, plus the nose moving. Best effort; thresholds in config.ts (CLOSE).
import { dist, oneEuro } from '../geometry.ts';
import type { Frame, RepEvent } from '../types.ts';
import { MIN_REP_MS, TOO_FAST } from '../engine.ts';
import { SUPPORT } from './config.ts';

const C = SUPPORT.CLOSE;

export const CLOSE_TIP = 'For the most accurate count, put the phone 1.5 to 2 m away so your whole body is in view.';
export const TOO_CLOSE = 'Move the phone back to about 2 m so your whole body is in view (or lay it flat 1.5 m away).';
/** Tip on every close-mode rep: it counts, but depth and body line were not seen. */
export const CLOSE_REP_TIP = 'Close mode, depth not checked: counted from your face and shoulders';

type Sizes = { eye: number | null; shoulders: number | null; noseY: number | null };

/** Face and shoulder size in the picture (image heights), from a frame of genuinely seen points. */
export function closeSizes(f: Frame): Sizes {
  const pair = (a: 'left_eye' | 'left_shoulder', b: 'right_eye' | 'right_shoulder') => {
    const l = f.j[a], r = f.j[b];
    return l && r && l[3] >= 0.5 && r[3] >= 0.5 ? dist([l[0], l[1], 0], [r[0], r[1], 0]) : null;
  };
  const n = f.j.nose;
  return { eye: pair('left_eye', 'right_eye'), shoulders: pair('left_shoulder', 'right_shoulder'), noseY: n && n[3] >= 0.5 ? n[1] : null };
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

/** One per stretch of close mode. Feed genuinely-seen frames; returns a rep when one completes. */
export function createCloseCounter() {
  const buf: Sizes[] = [];
  const times: number[] = [];
  let base: { eye: number | null; shoulders: number | null; noseY: number | null; scale: number } | null = null;
  let phase: ClosePhase = 'waiting';
  let peak = 0, noseMove = 0, lastEnd: number | null = null, ratioNow: number | null = null, repNo = 0;
  const smooth = oneEuro({ minCutoff: 1.5, beta: 0.5 });

  const ratio = (s: Sizes): number | null => {
    if (!base) return null;
    const rs: number[] = [];
    if (s.eye !== null && base.eye) rs.push(s.eye / base.eye);
    if (s.shoulders !== null && base.shoulders) rs.push(s.shoulders / base.shoulders);
    return rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
  };

  const tryBaseline = () => {
    const span = times.length ? times[times.length - 1] - times[0] : 0;
    if (buf.length < C.BASELINE_FRAMES && !(buf.length >= C.BASELINE_MIN_FRAMES && span >= C.BASELINE_MIN_MS)) return;
    const eyes = buf.map((s) => s.eye), sh = buf.map((s) => s.shoulders);
    const okEye = eyes.every((v) => v !== null) && spread(eyes as number[]) <= C.STABLE;
    const okSh = sh.every((v) => v !== null) && spread(sh as number[]) <= C.STABLE;
    if (!okEye && !okSh) return;
    // The other size gets a baseline too if it was seen in every frame and is only a little noisier.
    const loose = (xs: (number | null)[]) => xs.every((v) => v !== null) && spread(xs as number[]) <= C.SECOND_STABLE;
    const useEye = okEye || loose(eyes), useSh = okSh || loose(sh);
    const noses = buf.map((s) => s.noseY).filter((v): v is number => v !== null);
    const eye = useEye ? median(eyes as number[]) : null, shoulders = useSh ? median(sh as number[]) : null;
    // Nose movement is measured in eye distances (or a fifth of the shoulder width, about one eye distance).
    base = { eye, shoulders, noseY: noses.length ? median(noses) : null, scale: eye ?? shoulders! / 5 };
    phase = 'up';
  };

  return {
    get phase() { return phase; },
    get hasBaseline() { return base !== null; },
    get ratio() { return ratioNow; },
    push(f: Frame): RepEvent | null {
      const s = closeSizes(f);
      if (!base) {
        if (s.eye === null && s.shoulders === null) { buf.length = 0; times.length = 0; return null; }
        buf.push(s); times.push(f.t);
        if (buf.length > C.BASELINE_FRAMES) { buf.shift(); times.shift(); }
        tryBaseline();
        return null;
      }
      const raw = ratio(s);
      if (raw === null || raw < C.GLITCH_LOW) return null; // nothing to measure, or a one-frame tracking glitch
      const r = smooth(raw, f.t);
      ratioNow = r;
      const nose = s.noseY !== null && base.noseY !== null ? Math.abs(s.noseY - base.noseY) / base.scale : null;
      if (phase === 'up') {
        if (r >= 1 + C.DOWN) { phase = 'down'; peak = r; noseMove = nose ?? 0; return null; }
        if (r < 1 + C.UP) {
          // At the top: follow slow drift (the person shifts a little between reps).
          if (s.eye !== null && base.eye) base.eye += C.DRIFT * (s.eye - base.eye);
          if (s.shoulders !== null && base.shoulders) base.shoulders += C.DRIFT * (s.shoulders - base.shoulders);
          if (s.noseY !== null && base.noseY !== null) base.noseY += C.DRIFT * (s.noseY - base.noseY);
        }
        return null;
      }
      // down: wait until back near the baseline
      peak = Math.max(peak, r);
      if (nose !== null) noseMove = Math.max(noseMove, nose);
      if (r > 1 + C.UP) return null;
      phase = 'up';
      if (noseMove < C.NOSE_MOVE) return null; // the face got bigger but did not move: a lean, not a push-up
      repNo++;
      const fast = lastEnd !== null && f.t - lastEnd < MIN_REP_MS;
      lastEnd = f.t;
      const angles = { close_peak: Math.round(peak * 1000) / 1000, close_nose: Math.round(noseMove * 100) / 100 };
      return fast
        ? { rep_no: repNo, valid: false, reason: TOO_FAST, form_score: 1, angles }
        : { rep_no: repNo, valid: true, reason: CLOSE_REP_TIP, form_score: 1, angles };
    },
  };
}
