// Camera speed on the phone: how many pose results per second the model delivers, its average and its lowest
// one-second window (for the "Wrong count?" report), and why the model is slow, if it is. Pure (times are passed in).
// Changes nothing in how reps are judged.

/** Under this many results per second the referee sees too few frames of a quick rep. */
export const SLOW_FPS = 15;
/** How long it must stay that slow before the "slow or hot" chip shows. */
export const SLOW_FOR_MS = 3000;
const WINDOW_MS = 1000;
/**
 * A longer gap between two results means the model was not running (the set paused, the screen saving), not a slow
 * phone: the gap is left out of the average, and a new window starts. A real stall that long is missed.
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
};

export const NEW_FPS_METER: FpsMeter = { first: null, last: null, frames: 0, intervals: 0, activeMs: 0, winStart: null, winFrames: 0, min: null };

/** One pose result at time `t` (ms). Times going backwards start a new meter. */
export function stepFps(m: FpsMeter, t: number): FpsMeter {
  if (!Number.isFinite(t)) return m;
  if (m.last !== null && t < m.last) m = NEW_FPS_METER;
  if (m.first === null || m.winStart === null || m.last === null) return { ...NEW_FPS_METER, first: t, last: t, frames: 1, winStart: t, winFrames: 1 };
  const dt = t - m.last;
  if (dt > FPS_GAP_MS) return { ...m, last: t, frames: m.frames + 1, winStart: t, winFrames: 1 };
  const next = { ...m, last: t, frames: m.frames + 1, intervals: m.intervals + 1, activeMs: m.activeMs + dt };
  if (t - m.winStart < WINDOW_MS) return { ...next, winFrames: m.winFrames + 1 };
  // The window [winStart, t) is complete; this frame opens the next one.
  const fps = (m.winFrames * 1000) / (t - m.winStart);
  return {
    ...next,
    winStart: t,
    winFrames: 1,
    min: m.min === null ? fps : Math.min(m.min, fps),
  };
}

export type FpsStats = { avg: number | null; min: number | null };

/** Average over the time the model ran (one decimal) and the lowest one-second window. */
export function fpsStats(m: FpsMeter): FpsStats {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return { avg: m.activeMs > 0 ? r1((m.intervals * 1000) / m.activeMs) : null, min: m.min === null ? null : r1(m.min) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Slow or hot?
// The rate above counts only frames WITH a person in them, so it also drops when the person is half out of the picture,
// and the pose library itself slows down on purpose (12, then 5 a second) when nobody is there. Neither is a slow phone.
// The library's own counter (every run of the model) and its reason for the rate tell them apart.

/** Pose runs per second during setup: enough for the setup checks, about half the work of a 30 fps match. */
export const SETUP_FPS = 15;
/** The library's reason for the current rate (react-native-pose-detection LimitedBy). */
export type SpeedLimit = 'camera' | 'device' | 'target' | 'profile' | 'thermal' | 'lowPower' | 'idle' | 'paused';
export type CameraSpeed = { fps: number; limitedBy: SpeedLimit };
export type SlowCause = 'hot' | 'saver' | 'slow';

/** Why the model is too slow right now, or null when it is fine, resting (nobody there), or not measured yet. */
export function slowCause({ fps, limitedBy }: CameraSpeed): SlowCause | null {
  if (limitedBy === 'idle' || limitedBy === 'paused') return null;
  if (limitedBy === 'thermal') return fps < SLOW_FPS ? 'hot' : null; // 0 = stopped by the heat
  if (fps <= 0) return null;
  // During setup we ask for SETUP_FPS ourselves: a little under it is normal.
  if (fps >= (limitedBy === 'target' ? SETUP_FPS * 0.7 : SLOW_FPS)) return null;
  return limitedBy === 'lowPower' ? 'saver' : 'slow';
}

export type SlowState = { cause: SlowCause | null; since: number; shown: SlowCause | null };
export const NOT_SLOW: SlowState = { cause: null, since: 0, shown: null };

/** `shown` = the cause to tell the user: only after SLOW_FOR_MS of being slow without a break. */
export function stepSlow(s: SlowState, speed: CameraSpeed | null, now: number): SlowState {
  const cause = speed && slowCause(speed);
  if (!cause) return NOT_SLOW;
  const since = s.cause ? s.since : now;
  return { cause, since, shown: now - since >= SLOW_FOR_MS ? cause : null };
}

export const SLOW_TEXT: Record<SlowCause, string> = {
  hot: 'Phone is hot: let it cool, take the case off',
  saver: 'Battery saver slows the camera: turn it off',
  slow: 'Camera is slow on this phone: close other apps',
};
