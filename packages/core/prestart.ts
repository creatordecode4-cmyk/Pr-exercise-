// Pre-start rules for a camera set on the phone (pure: no network, no storage, no clock of its own).
// - Practice match vs a BOT: the camera checks are ADVICE only. Start is always on ("Start anyway"), and when every
//   check passes a 3 s countdown starts by itself.
// - Ranked / real battles and solo sets: the checks are REQUIRED (with the faster, gentler MATCH_SETUP thresholds).
// None of this touches what the referee or the server verify: it only decides when the Start button is enabled.
import type { SetupCheck, SetupCheckId } from './referee/setup.ts';

export type PrestartMode = 'advice' | 'required';

/** Advice only in a practice match vs the BOT (bot set, no battle); required everywhere else. */
export function prestartMode(m: { bot: unknown; battle: unknown }): PrestartMode {
  return m.bot != null && m.battle == null ? 'advice' : 'required';
}

export const COUNTDOWN_MS = 3000;

export type StartButton = { enabled: boolean; label: string };

/** The Start button: always enabled in practice; in a required check, only when every check passes. */
export function startButton(mode: PrestartMode, ready: boolean, starting: boolean): StartButton {
  if (starting) return { enabled: false, label: 'Starting…' };
  if (ready) return { enabled: true, label: 'Start' };
  return mode === 'advice' ? { enabled: true, label: 'Start anyway' } : { enabled: false, label: 'Fix the checks to start' };
}

/**
 * Should the 3 s countdown start by itself now? Practice only, once per screen (after a Cancel the player
 * starts it with the button), and only when every check passes.
 */
export function autoCountdownDue(s: { mode: PrestartMode; ready: boolean; autoUsed: boolean; counting: boolean }): boolean {
  return s.mode === 'advice' && s.ready && !s.autoUsed && !s.counting;
}

/** Whole seconds left in a countdown that began at `startedAt` (3, 2, 1, then 0 = go). */
export function countdownLeft(startedAt: number, now: number, ms = COUNTDOWN_MS): number {
  return Math.max(0, Math.ceil((startedAt + ms - now) / 1000));
}

/** Which problem to fix first: the ones that make the others pointless come first. */
const PRIORITY: readonly SetupCheckId[] = ['body', 'distance', 'side', 'light', 'confidence', 'steady'];

export type SetupCard = {
  /** waiting: no checks from the camera yet; ok: all pass; fix: some fail. */
  state: 'waiting' | 'ok' | 'fix';
  /** Failed checks only, most important first, at most `max`. `text` is one short line, `full` the whole advice. */
  lines: { id: SetupCheckId; text: string; full: string }[];
  /** Failed checks not shown. */
  more: number;
};

/** The small checklist card: only failed checks, at most `max` lines, so it does not cover the camera. */
export function setupCard(checks: readonly SetupCheck[] | null, max = 3): SetupCard {
  if (!checks) return { state: 'waiting', lines: [], more: 0 };
  const failed = checks.filter((c) => !c.ok)
    .sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id));
  if (!failed.length) return { state: 'ok', lines: [], more: 0 };
  const shown = failed.slice(0, max).map((c) => ({ id: c.id, text: c.short ?? c.fix ?? c.label, full: `${c.label}: ${c.fix ?? ''}`.trim() }));
  return { state: 'fix', lines: shown, more: failed.length - shown.length };
}

/** In-match lead line next to the bot's name: never repeats the name the line already shows. */
export function botLeadText(you: number, bot: number): string {
  return you > bot ? 'You lead' : you < bot ? 'BOT leads' : 'Level';
}
