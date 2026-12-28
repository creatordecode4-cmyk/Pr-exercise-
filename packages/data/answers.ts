// The user's answers on their own profile row (RLS: own row only). Target weight is never sent: it stays on the phone.
import type { CheckIn, SavedTo } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

/** The saved_answers migration is not applied yet: PostgREST does not know the column (PGRST204), or Postgres (42703). */
const noColumn = (e: { code?: string }) => e.code === 'PGRST204' || e.code === '42703';

/** Saves goal, level and training days; `a` null = the questions were skipped. 'goal' = the server has no place for the
 *  days yet, so only goal and level were saved. Throws unless the server confirms the row. */
export async function saveAnswers(db: SupabaseClient, userId: string, a: Pick<CheckIn, 'goal' | 'level' | 'days'> | null, at: string): Promise<SavedTo> {
  const put = (row: Record<string, unknown>) => db.from('profiles').update(row).eq('id', userId).select('id');
  const base = a ? { goal: a.goal, level: a.level } : null;
  let to: SavedTo = 'all';
  let r = await put({ ...base, ...(a && a.days !== null ? { training_days: a.days } : {}), answers_at: at });
  if (r.error && base && noColumn(r.error)) { to = 'goal'; r = await put(base); }
  if (r.error) throw new Error(r.error.message);
  if (r.data?.length !== 1) throw new Error('The server did not confirm. Try again.');
  return to;
}
