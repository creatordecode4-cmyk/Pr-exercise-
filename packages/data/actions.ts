// Writes shared by the phone and web apps. Each one is a server function that checks the caller (RLS-safe,
// security definer): log_meal, request_friend, send_challenge. A call only counts as done when the server
// returns its result; its error text is passed on as is (it is written for people).
import { isMatchExercise, NOT_A_MATCH_EXERCISE, toLogRows, type MealItem, type MealLabel } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Card } from './social';

const NO_ANSWER = 'The server did not confirm. Check your connection and try again.';

async function call<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  if (data === null || data === undefined) throw new Error(NO_ANSWER);
  return data as T;
}

/** Logs a meal (1 to 30 items). Returns the new meal id. */
export const logMeal = (db: SupabaseClient, label: MealLabel, items: MealItem[], scanId: string | null = null) =>
  call<string>(db, 'log_meal', { p_label: label, p_items: toLogRows(items), p_scan: scanId });

/** Asks a player to be friends by username. If they already asked you, you become friends. */
export const requestFriend = async (db: SupabaseClient, username: string): Promise<Card> =>
  ({ ...(await call<Omit<Card, 'online'>>(db, 'request_friend', { p_username: username })), online: null });

/** Turn-based ranked challenge to a friend (30, 60 or 90 s). Returns the battle id. Both sets are played in the phone app.
 *  Only MATCH_CAMERA_EXERCISES: checked here for a clear message, and again by the server (send_challenge). */
export const sendChallenge = async (db: SupabaseClient, opponent: string, exerciseId: string, seconds: number) => {
  if (!isMatchExercise(exerciseId)) throw new Error(NOT_A_MATCH_EXERCISE);
  return call<string>(db, 'send_challenge', { p_opponent: opponent, p_exercise: exerciseId, p_duration: seconds });
};
