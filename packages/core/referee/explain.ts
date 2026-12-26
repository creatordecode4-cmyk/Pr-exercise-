// Explaining the count, and getting in position before the clock (pure: no clock, storage or network of its own).
// Nothing here changes what the referee counts: it only explains its decisions and decides WHEN a match clock starts.
import { KNEE_PUSHUP_REASON, LEGS_UNSEEN } from './exercises/pushup.ts';
import { FRONT_ARMS_OUT, KNEES_ON_FLOOR, LEGS_NOT_CHECKED } from './front.ts';
import { INTEGRITY_REASONS } from './integrity.ts';
import { TOO_FAST } from './engine.ts';
import { FACING_LIMIT, MIN_VISIBILITY, facingRatio, poseView } from './geometry.ts';
import { COUNTDOWN_MS } from '../prestart.ts';
import type { SetupCheck } from './setup.ts';
import type { Frame, RepEvent } from './types.ts';

// ---------------------------------------------------------------------------------------------------------------------
// 1) "Get in position" before the match clock

/** Side-on seen this long (about a second) starts the 3-2-1. */
export const POSITION_HOLD_MS = 1_000;
/** During the 3-2-1, side-on not seen for this long cancels it (shorter = a blink of the pose model, ignored). */
export const POSITION_LOST_MS = 500;
/** Only after this long does the panel offer a small "Start anyway". Nothing ever starts by itself without side-on. */
export const START_ANYWAY_MS = 20_000;

/** Of the recent frames, at least this share (and 3 frames) must show both shoulders and both hips... */
const SURE_SHARE = 0.3;
/** ...and this share of those must be side-on. */
const SIDE_SHARE = 0.8;

/**
 * Is the person side-on in the recent frames? true / false only from frames with both shoulders and both hips seen,
 * the same proof the referee needs before it counts (session.ts). Otherwise null = can't tell: a hidden shoulder is
 * never "side-on" (the setup check 'side' is gentler and does pass then, so a match could start and count 0).
 */
export function sideOnSeen(frames: readonly Frame[]): boolean | null {
  const ratios: number[] = [];
  for (const f of frames) {
    const p = poseView(f);
    if (!p.get('left_shoulder') || !p.get('right_shoulder') || !p.get('left_hip') || !p.get('right_hip')) continue;
    const r = facingRatio(p);
    if (r !== null) ratios.push(r);
  }
  if (ratios.length < 3 || ratios.length < frames.length * SURE_SHARE) return null;
  return ratios.filter((r) => r < FACING_LIMIT).length >= ratios.length * SIDE_SHARE;
}

/** The "Legs in view" chip: the setup check 'body'. Advice only. null = no camera reading yet. */
export const legsInView = (checks: readonly SetupCheck[] | null): boolean | null =>
  checks?.find((c) => c.id === 'body')?.ok ?? null;

/** Why the clock started: side-on was seen, or the "Start anyway" tap. */
export type PositionGo = 'side_on' | 'anyway';
export type PositionGate = {
  startedAt: number;
  /** The last reading (sideOnSeen). */
  sideOn: boolean | null;
  sideSince: number | null;
  lostSince: number | null;
  /** The 3-2-1 runs since (null = waiting for side-on). */
  countFrom: number | null;
  /** "Start anyway" was tapped: the 3-2-1 runs without side-on. */
  forced: boolean;
  done: PositionGo | null;
};

export const startPositionGate = (now: number): PositionGate =>
  ({ startedAt: now, sideOn: null, sideSince: null, lostSince: null, countFrom: null, forced: false, done: null });

/** Show "Start anyway"? Only after START_ANYWAY_MS, and not while the 3-2-1 runs. */
export const canStartAnyway = (g: PositionGate, now: number) => g.countFrom === null && now - g.startedAt >= START_ANYWAY_MS;

/**
 * One step of the get-in-position phase: side-on for POSITION_HOLD_MS -> 3-2-1 -> done. The match clock and the BOT
 * schedule start only at `done`. `anyway` = the "Start anyway" tap (ignored before START_ANYWAY_MS).
 * `countdownMs` 0 = no 3-2-1 here (live battles: the server runs its own, the same moment on both phones).
 */
export function stepPositionGate(g: PositionGate, now: number, sideOn: boolean | null, { anyway = false, countdownMs = COUNTDOWN_MS } = {}): PositionGate {
  if (g.done) return g;
  const forced = g.forced || (anyway && canStartAnyway(g, now));
  const seen = sideOn === true;
  const sideSince = seen ? g.sideSince ?? now : null;
  const lostSince = seen || forced ? null : g.lostSince ?? now;
  let countFrom = g.countFrom;
  if (lostSince !== null && now - lostSince >= POSITION_LOST_MS) countFrom = null;
  if (countFrom === null && (forced || (sideSince !== null && now - sideSince >= POSITION_HOLD_MS))) countFrom = now;
  const done = countFrom !== null && lostSince === null && now - countFrom >= countdownMs ? (forced ? 'anyway' : 'side_on') : null;
  return { startedAt: g.startedAt, sideOn, sideSince, lostSince, countFrom, forced, done };
}

/** No pose for this long: the skeleton on screen is old, so it is cleared and "Can't see you" shows. */
export const POSE_LOST_MS = 500;
export const poseLost = (lastPoseAt: number, now: number) => now - lastPoseAt >= POSE_LOST_MS;
/** A frame with at least one joint clear enough to draw. */
export const hasPose = (f: Frame) => Object.values(f.j).some((l) => l !== undefined && l[3] >= MIN_VISIBILITY);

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
export const WHY_TIP_FRONT = 'Phone about 1.5 m in front of your head, shoulders, elbows and hands in the picture';
/** Paused (facing the camera) longer than this is worth explaining even when every rep counted. */
export const WHY_PAUSE_MS = 3_000;

export type WhyKind = 'facing' | 'knees' | 'shallow' | 'body' | 'legs_unseen' | 'too_fast' | 'camera' | 'other';
export type WhyLine = { kind: WhyKind; n: number; text: string };
export type Why = { title: string; lines: WhyLine[]; tip: string };

const BODY_PREFIXES = ['Body not straight', 'Hips sagging', 'Hips too high', 'Back not straight', 'Hips dropping'];
const CAMERA = new Set([...Object.values(INTEGRITY_REASONS), FRONT_ARMS_OUT]);

/** Which group a rep's reason belongs to (the referee's own words, nothing re-judged). */
export function whyKind(reason: string | null | undefined): WhyKind {
  if (!reason) return 'other';
  if (reason === KNEE_PUSHUP_REASON || reason === KNEES_ON_FLOOR) return 'knees';
  if (reason === LEGS_UNSEEN || reason === LEGS_NOT_CHECKED) return 'legs_unseen';
  if (reason === TOO_FAST) return 'too_fast';
  if (reason.startsWith('Not deep enough')) return 'shallow';
  if (BODY_PREFIXES.some((p) => reason.startsWith(p))) return 'body';
  if (CAMERA.has(reason)) return 'camera';
  return 'other';
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The result screen's breakdown, or null when there is nothing to explain (every rep counted and paused for 3 s or
 * less). `front`: the set was filmed from the front (BOT push-ups). `valid` = the number counted. Counted reps with the legs unseen are listed as approximate.
 */
export function whyBreakdown(reps: readonly Pick<RepEvent, 'valid' | 'reason'>[], pausedMs = 0, front = false): Why | null {
  const missed = reps.filter((r) => !r.valid);
  const unchecked = front && reps.some((r) => r.valid && r.reason === LEGS_NOT_CHECKED);
  if (!missed.length && pausedMs <= WHY_PAUSE_MS && !unchecked) return null;
  const counts = new Map<WhyKind, number>();
  for (const r of missed) { const k = whyKind(r.reason); counts.set(k, (counts.get(k) ?? 0) + 1); }
  const approx = reps.filter((r) => r.valid && whyKind(r.reason) === 'legs_unseen').length;
  const lines: WhyLine[] = [];
  const secs = Math.round(pausedMs / 1000);
  if (secs > 0) lines.push({ kind: 'facing', n: secs, text: front ? `${secs} s when I couldn't see your arms or you were not facing the phone: reps are not counted then` : `${secs} s facing the camera: reps are not counted then` });
  const add = (k: WhyKind, text: (n: number) => string) => { const n = counts.get(k); if (n) lines.push({ kind: k, n, text: text(n) }); };
  add('knees', (n) => `${plural(n, 'knee push-up', 'knee push-ups')}: keep your legs straight`);
  add('shallow', (n) => `${plural(n, 'rep', 'reps')} too shallow: go lower`);
  add('body', (n) => `${plural(n, 'rep', 'reps')} with the body not straight`);
  add('too_fast', (n) => `${plural(n, 'rep', 'reps')} too fast`);
  add('camera', (n) => `${plural(n, 'rep', 'reps')} lost by the camera`);
  add('legs_unseen', (n) => `${plural(n, 'rep', 'reps')} with the legs out of view`);
  add('other', (n) => `${plural(n, 'other rep', 'other reps')} not counted`);
  if (approx) lines.push({ kind: 'legs_unseen', n: approx, text: front ? `${plural(approx, 'rep', 'reps')} counted. ${LEGS_NOT_CHECKED}` : `${plural(approx, 'rep', 'reps')} counted as approximate: legs not in view` });
  const valid = reps.length - missed.length;
  return { title: missed.length || !front ? `Why only ${valid} counted` : `${valid} counted`, lines, tip: front ? WHY_TIP_FRONT : WHY_TIP };
}
