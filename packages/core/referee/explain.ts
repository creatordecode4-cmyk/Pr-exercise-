// Explaining the count, and getting in position before the clock (pure: no clock, storage or network of its own).
// Nothing here changes what the referee counts: it only explains its decisions and decides WHEN a match clock starts.
import { KNEE_PUSHUP_REASON, LEGS_UNSEEN } from './exercises/pushup.ts';
import { INTEGRITY_REASONS } from './integrity.ts';
import { TOO_FAST } from './engine.ts';
import type { SetupCheck } from './setup.ts';
import type { RepEvent } from './types.ts';

// ---------------------------------------------------------------------------------------------------------------------
// 1) "Get in position" before the match clock

/** The get-in-position phase lasts at most this long; then the clock starts anyway. */
export const POSITION_MAX_MS = 15_000;
/** Both chips green this long (about a second) starts the clock by itself. */
export const POSITION_HOLD_MS = 1_000;

export type PositionChips = {
  /** "Side-on": the setup check 'side'. null = no camera reading yet. */
  sideOn: boolean | null;
  /** "Legs in view": the setup check 'body' (whole body in the picture; push-ups may read the knee for the feet). */
  legsInView: boolean | null;
};

/** The two chips, from the existing setup checks (no new rule). */
export function positionChips(checks: readonly SetupCheck[] | null): PositionChips {
  const ok = (id: SetupCheck['id']) => (checks ? checks.find((c) => c.id === id)?.ok ?? null : null);
  return { sideOn: ok('side'), legsInView: ok('body') };
}

export type PositionGate = { startedAt: number; greenSince: number | null; done: PositionGo | null };
/** Why the clock started: both chips held green, the "I'm ready" tap, or the 15 s limit. */
export type PositionGo = 'ready' | 'tapped' | 'timeout';

export const startPositionGate = (now: number): PositionGate => ({ startedAt: now, greenSince: null, done: null });

/**
 * One step of the get-in-position phase. `go` is set once (the first time a start reason holds) and stays.
 * The match clock and the BOT schedule start only then, so the BOT never gets a head start.
 */
export function stepPositionGate(g: PositionGate, now: number, chips: PositionChips, tapped = false): PositionGate {
  if (g.done) return g;
  const green = chips.sideOn === true && chips.legsInView === true;
  const greenSince = green ? g.greenSince ?? now : null;
  const done: PositionGo | null = tapped ? 'tapped'
    : greenSince !== null && now - greenSince >= POSITION_HOLD_MS ? 'ready'
    : now - g.startedAt >= POSITION_MAX_MS ? 'timeout' : null;
  return { startedAt: g.startedAt, greenSince, done };
}

/** Whole seconds left before the clock starts anyway (15 … 0). */
export const positionSecondsLeft = (g: PositionGate, now: number) =>
  Math.max(0, Math.ceil((g.startedAt + POSITION_MAX_MS - now) / 1000));

// ---------------------------------------------------------------------------------------------------------------------
// 2) Time with counting paused (facing the camera)

/** A gap between frames longer than this is not counted as paused time (the app was in the background, a stall). */
export const PAUSE_MAX_GAP_MS = 500;

/**
 * Adds up the time counting was paused, from frame to frame: the time since the previous frame counts when both
 * frames were paused. Pure: the caller keeps the returned state.
 */
export type PauseClock = { ms: number; lastT: number | null; lastPaused: boolean };
export const NO_PAUSE: PauseClock = { ms: 0, lastT: null, lastPaused: false };
export function stepPauseClock(c: PauseClock, t: number, paused: boolean): PauseClock {
  const dt = c.lastT === null ? 0 : t - c.lastT;
  const add = paused && c.lastPaused && dt > 0 && dt <= PAUSE_MAX_GAP_MS ? dt : 0;
  return { ms: c.ms + add, lastT: t, lastPaused: paused };
}

// ---------------------------------------------------------------------------------------------------------------------
// 3) "Why only N counted"

export const WHY_TIP = 'Phone on the floor, about 2 m away, you side-on';
/** Paused (facing the camera) longer than this is worth explaining even when every rep counted. */
export const WHY_PAUSE_MS = 3_000;

export type WhyKind = 'facing' | 'knees' | 'shallow' | 'body' | 'legs_unseen' | 'too_fast' | 'camera' | 'other';
export type WhyLine = { kind: WhyKind; n: number; text: string };
export type Why = { title: string; lines: WhyLine[]; tip: string };

const BODY_PREFIXES = ['Body not straight', 'Hips sagging', 'Hips too high', 'Back not straight', 'Hips dropping'];
const CAMERA = new Set(Object.values(INTEGRITY_REASONS));

/** Which group a rep's reason belongs to (the referee's own words, nothing re-judged). */
export function whyKind(reason: string | null | undefined): WhyKind {
  if (!reason) return 'other';
  if (reason === KNEE_PUSHUP_REASON) return 'knees';
  if (reason === LEGS_UNSEEN) return 'legs_unseen';
  if (reason === TOO_FAST) return 'too_fast';
  if (reason.startsWith('Not deep enough')) return 'shallow';
  if (BODY_PREFIXES.some((p) => reason.startsWith(p))) return 'body';
  if (CAMERA.has(reason)) return 'camera';
  return 'other';
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The result screen's breakdown, or null when there is nothing to explain (every rep counted and paused for 3 s or
 * less). `valid` = the number counted. Counted reps with the legs unseen are listed as approximate.
 */
export function whyBreakdown(reps: readonly Pick<RepEvent, 'valid' | 'reason'>[], pausedMs = 0): Why | null {
  const missed = reps.filter((r) => !r.valid);
  if (!missed.length && pausedMs <= WHY_PAUSE_MS) return null;
  const counts = new Map<WhyKind, number>();
  for (const r of missed) { const k = whyKind(r.reason); counts.set(k, (counts.get(k) ?? 0) + 1); }
  const approx = reps.filter((r) => r.valid && whyKind(r.reason) === 'legs_unseen').length;
  const lines: WhyLine[] = [];
  const secs = Math.round(pausedMs / 1000);
  if (secs > 0) lines.push({ kind: 'facing', n: secs, text: `${secs} s facing the camera: reps are not counted then` });
  const add = (k: WhyKind, text: (n: number) => string) => { const n = counts.get(k); if (n) lines.push({ kind: k, n, text: text(n) }); };
  add('knees', (n) => `${plural(n, 'knee push-up', 'knee push-ups')}: keep your legs straight`);
  add('shallow', (n) => `${plural(n, 'rep', 'reps')} too shallow: go lower`);
  add('body', (n) => `${plural(n, 'rep', 'reps')} with the body not straight`);
  add('too_fast', (n) => `${plural(n, 'rep', 'reps')} too fast`);
  add('camera', (n) => `${plural(n, 'rep', 'reps')} lost by the camera`);
  add('legs_unseen', (n) => `${plural(n, 'rep', 'reps')} with the legs out of view`);
  add('other', (n) => `${plural(n, 'other rep', 'other reps')} not counted`);
  if (approx) lines.push({ kind: 'legs_unseen', n: approx, text: `${plural(approx, 'rep', 'reps')} counted as approximate: legs not in view` });
  const valid = reps.length - missed.length;
  return { title: `Why only ${valid} counted`, lines, tip: WHY_TIP };
}
