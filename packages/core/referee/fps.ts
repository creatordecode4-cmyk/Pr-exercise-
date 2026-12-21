// Camera speed on the phone: how many pose results per second the model delivers, its average and its lowest
// one-second window, and whether it has stayed under SLOW_FPS long enough to tell the user. Pure (times are passed in).
// Changes nothing in how reps are judged.

/** Under this many results per second the referee sees too few frames of a quick rep. */
export const SLOW_FPS = 15;
/** How long it must stay that slow before the "slow or hot" chip shows. */
export const SLOW_FOR_MS = 3000;
export const SLOW_PHONE_TEXT = 'Phone is slow or hot: close other apps';
const WINDOW_MS = 1000;
/**
 * A longer gap between two results means the model was not running (the set paused, the screen saving), not a slow
 * phone: the gap is left out of the average and the slow run, and a new window starts. A real stall that long is missed.
 */
export const FPS_GAP_MS = 1000;

export type FpsMeter = {
  first: number | null;
  last: number | null;
  frames: number;
  /** Gaps between results that were measured (under FPS_GAP_MS), and their total time, for the average. */
  intervals: number;
  activeMs: number;
  /** The current one-second window. */
  winStart: number | null;
  winFrames: number;
  /** Lowest completed window, results per second. */
  min: number | null;
  /** Start of the run of slow windows, null when the last window was fast enough. */
  lowSince: number | null;
  slow: boolean;
};

export const NEW_FPS_METER: FpsMeter = { first: null, last: null, frames: 0, intervals: 0, activeMs: 0, winStart: null, winFrames: 0, min: null, lowSince: null, slow: false };

/** One pose result at time `t` (ms). Times going backwards start a new meter. */
export function stepFps(m: FpsMeter, t: number): FpsMeter {
  if (!Number.isFinite(t)) return m;
  if (m.last !== null && t < m.last) m = NEW_FPS_METER;
  if (m.first === null || m.winStart === null || m.last === null) return { ...NEW_FPS_METER, first: t, last: t, frames: 1, winStart: t, winFrames: 1 };
  const dt = t - m.last;
  if (dt > FPS_GAP_MS) return { ...m, last: t, frames: m.frames + 1, winStart: t, winFrames: 1, lowSince: null, slow: false };
  const next = { ...m, last: t, frames: m.frames + 1, intervals: m.intervals + 1, activeMs: m.activeMs + dt };
  if (t - m.winStart < WINDOW_MS) return { ...next, winFrames: m.winFrames + 1 };
  // The window [winStart, t) is complete; this frame opens the next one.
  const fps = (m.winFrames * 1000) / (t - m.winStart);
  const lowSince = fps < SLOW_FPS ? m.lowSince ?? m.winStart : null;
  return {
    ...next,
    winStart: t,
    winFrames: 1,
    min: m.min === null ? fps : Math.min(m.min, fps),
    lowSince,
    slow: lowSince !== null && t - lowSince >= SLOW_FOR_MS,
  };
}

export type FpsStats = { avg: number | null; min: number | null; slow: boolean };

/** Average over the time the model ran (one decimal), the lowest one-second window, and the slow flag. */
export function fpsStats(m: FpsMeter): FpsStats {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return { avg: m.activeMs > 0 ? r1((m.intervals * 1000) / m.activeMs) : null, min: m.min === null ? null : r1(m.min), slow: m.slow };
}
