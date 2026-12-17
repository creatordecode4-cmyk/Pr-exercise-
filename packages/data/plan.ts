// Solo level plan: Beginner / Intermediate / Advanced. Practice only (self-reported): no XP, no finish_session,
// never rank or matchmaking. Tables user_plan + plan_sessions (migration 20261220000000_user_plan.sql); RLS: own rows.
// Callers fall back to local storage while the tables are missing (PlanTableMissing) or the network is down.
import type { LevelState, PlanDayNo, PlanLevel, PlanResults } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

/** The plan tables are not in the database yet (migration not applied). */
export class PlanTableMissing extends Error {
  constructor(message = 'Plan tables are not set up yet') { super(message); this.name = 'PlanTableMissing'; }
}

type PgError = { code?: string; message?: string } | null | undefined;

/** Postgres 42P01 / PostgREST PGRST205 / PGRST204-ish "schema cache" errors mean the table is not there. */
export function isMissingTable(e: PgError): boolean {
  if (!e) return false;
  if (e.code === '42P01' || e.code === 'PGRST205') return true;
  return /could not find the table|relation .* does not exist|schema cache/i.test(e.message ?? '');
}

function fail(e: PgError, fallback: string): never {
  if (isMissingTable(e)) throw new PlanTableMissing();
  throw new Error(e?.message ?? fallback);
}

/** The signed-in user's plan row, or null when they have none yet. Raw values: parse with parseLevelState. */
export async function loadLevelState(db: SupabaseClient): Promise<{ level: string; nextDay: number; hitStreak: number } | null> {
  const { data, error } = await db.from('user_plan').select('level, next_day, hit_streak').maybeSingle();
  if (error) fail(error, 'Could not load your plan');
  if (!data) return null;
  return { level: data.level as string, nextDay: data.next_day as number, hitStreak: data.hit_streak as number };
}

export type PlanSessionToSave = { level: PlanLevel; day: PlanDayNo; goalMet: boolean; results: PlanResults; state: LevelState };

/**
 * Records a finished practice session and the new plan state. Throws (PlanTableMissing or Error) when the server
 * did not take it, so the caller can keep it locally. Not one transaction: if the session row lands and the state
 * update fails, a retry would add a second session row; the caller keeps its local copy in that case.
 */
export async function savePlanSession(db: SupabaseClient, userId: string, s: PlanSessionToSave): Promise<void> {
  const ins = await db.from('plan_sessions').insert({ level: s.level, day: s.day, goal_met: s.goalMet, results: s.results });
  if (ins.error) fail(ins.error, 'Could not save the session');
  await saveLevelState(db, userId, s.state);
}

/** Writes the plan state (first time: insert). */
export async function saveLevelState(db: SupabaseClient, userId: string, st: LevelState): Promise<void> {
  const { error } = await db.from('user_plan').upsert(
    { user_id: userId, level: st.level, next_day: st.nextDay, hit_streak: st.hitStreak, updated_at: new Date().toISOString() },
    { onConflict: 'user_id' },
  );
  if (error) fail(error, 'Could not save your plan');
}

/** Dates (ISO timestamps) of recent practice sessions, newest first, for the practice streak. */
export async function recentPlanSessionDates(db: SupabaseClient, limit = 60): Promise<string[]> {
  const { data, error } = await db.from('plan_sessions').select('created_at').order('created_at', { ascending: false }).limit(limit);
  if (error) fail(error, 'Could not load your sessions');
  return (data ?? []).map((r) => r.created_at as string);
}
