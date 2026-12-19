// "Play without camera": a practice match vs the BOT when the phone's camera/pose engine can't start.
// The player counts their own reps by tapping, or times their own plank. Nothing here is checked by
// the referee, so it is practice only: never a ranked battle, never XP, never rank, never uploaded.
// Pure (no network, no storage); the phone screen holds the state.
import { MIN_REP_MS } from './referee/engine.ts';

/** Shown everywhere tap counting appears: the button, the match screen and the result. */
export const TAP_PRACTICE_LABEL = 'Practice only - tap count, no rank, no XP';

/** Only a practice match vs the BOT may fall back to tapping; a real battle (ranked or friend) never may. */
export function canPlayWithoutCamera(m: { bot: unknown; battle: unknown }): boolean {
  return m.bot != null && m.battle == null;
}

export type TapReps = { count: number; lastAt: number | null };
export const NO_TAPS: TapReps = { count: 0, lastAt: null };

/**
 * One tap at `at` ms (match clock). Counts one rep unless it comes sooner than MIN_REP_MS after the last
 * counted tap, or after the match ended (`endMs`). Ignored taps don't move the window.
 */
export function tapRep(s: TapReps, at: number, endMs: number): TapReps {
  if (at < 0 || at > endMs) return s;
  if (s.lastAt !== null && at - s.lastAt < MIN_REP_MS) return s;
  return { count: s.count + 1, lastAt: at };
}

/** Plank: a timer the player starts and stops. `since` is set while it runs. */
export type TapHold = { heldMs: number; since: number | null };
export const NO_HOLD: TapHold = { heldMs: 0, since: null };

const clamp = (at: number, endMs: number) => Math.min(Math.max(at, 0), endMs);

export function startHold(s: TapHold, at: number, endMs: number): TapHold {
  return s.since !== null || at >= endMs ? s : { ...s, since: clamp(at, endMs) };
}

export function stopHold(s: TapHold, at: number, endMs: number): TapHold {
  if (s.since === null) return s;
  return { heldMs: s.heldMs + Math.max(0, clamp(at, endMs) - s.since), since: null };
}

/** Whole seconds held up to `now` (a running timer counts up to now, never past the match end). */
export function heldSeconds(s: TapHold, now: number, endMs: number): number {
  const running = s.since === null ? 0 : Math.max(0, clamp(now, endMs) - s.since);
  return Math.floor((s.heldMs + running) / 1000);
}
