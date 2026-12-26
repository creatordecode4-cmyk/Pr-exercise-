// Ranked 1v1 matches: the ONLY exercises a battle can use, and the words around them.
// Every battle is ranked and camera-verified. The server enforces the same list (send_challenge /
// send_live_challenge, migration 20261221000000_battle_camera_exercises.sql).
// Battles that already exist are never checked against this list: refereePath opens any exercise the referee knows.
import { MATCH_CAMERA_EXERCISES, type MatchCameraExercise } from './referee/support/config.ts';
import { EXERCISES } from './referee/exercises/index.ts';
import type { IntegrityFlags } from './referee/integrity.ts';
import type { Exercise } from './referee/types.ts';
import { REFEREE_VERSION } from './referee/replay.ts';
import { SPOT_CARD } from './referee/support/coach.ts';

export { MATCH_CAMERA_EXERCISES, type MatchCameraExercise };

/** Can a NEW battle use this exercise? */
export const isMatchExercise = (id: unknown): id is MatchCameraExercise =>
  typeof id === 'string' && (MATCH_CAMERA_EXERCISES as readonly string[]).includes(id);

/** What a battle exercise picker offers: exactly MATCH_CAMERA_EXERCISES, in that order. */
export const matchExercises = (): Exercise[] => MATCH_CAMERA_EXERCISES.map((id) => EXERCISES[id]);

/** Weakest camera count (catalog camera support "basic"): shown with a "Beta" label in matches. */
export const isBetaMatchExercise = (id: string) => id === 'pullup';

export const MATCH_CAMERA_COPY = 'Ranked matches use your camera to count reps. The camera works on your phone; no video is uploaded.';
/** What really leaves the phone for a match set (rep_events rows + the set's check flags). */
export const MATCH_UPLOAD_COPY = 'Only your rep results are sent: count, timing, form score, a few joint angles and camera-check notes.';
export const NOT_A_MATCH_EXERCISE = 'Ranked matches are push-ups, squats, pull-ups and planks only.';
export const APPROXIMATE_MATCH_NOTE = 'Approximate count: this match is marked for review and gets no XP until a reviewer clears it.';

/**
 * Flags sent with a match set: the referee's own flags, plus the referee version (information only, a modified app
 * can send anything) and `approximate` when the player skipped the camera check. The server turns `approximate`
 * into a review reason, so the battle is 'flagged' (no XP until clear_battle), the same path as the other flags.
 */
export type MatchFlags = IntegrityFlags & { referee?: string; approximate?: boolean };
export function matchFlags(flags: IntegrityFlags, approximate: boolean): MatchFlags {
  return { ...flags, referee: REFEREE_VERSION, ...(approximate ? { approximate: true } : {}) };
}

/** The phone's referee screen for a battle set (expo-router path). Works for old battles of other exercises too. */
export const refereePath = (b: { id: string; exercise_id: string; duration_s: number; mode?: 'async' | 'live' | string }) =>
  `/referee/${encodeURIComponent(b.exercise_id)}?battle=${encodeURIComponent(b.id)}&seconds=${b.duration_s}${b.mode === 'live' ? '&live=1' : ''}` as const;

/**
 * Counted from the front (referee/front-count.ts)? Only push-ups in a practice match vs a BOT: no rank, no XP, nothing
 * uploaded. Ranked and live matches are side-on.
 */
export const isFrontViewSet = (o: { bot: boolean; exerciseId: string }) => o.bot && o.exerciseId === 'pushup';
export const FRONT_PUSHUP_SPOT = { title: 'Best phone spot for push-ups vs a BOT', beta: true, lines: [
  'In front of your head, about 2 m away, selfie camera on',
  'Raised to about knee height (a chair or a box) and tilted down a little, so your knees and feet show',
  'Legs straight, knees off the floor. Reps count only when both knees and both feet are seen',
] } as const;

/** The recommended phone spot shown in the match camera check: the PR #35 spot card when there is one, else the
 *  exercise's own camera line. */
export function matchSpot(id: string): { title: string; lines: readonly string[]; beta: boolean } {
  const card = SPOT_CARD[id];
  const ex = EXERCISES[id];
  const beta = isBetaMatchExercise(id);
  if (card) return { ...card, beta };
  return { title: `Best phone spot for ${ex ? ex.name.toLowerCase() : 'this exercise'}`, lines: ex ? [ex.camera] : [], beta };
}
