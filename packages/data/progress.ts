// XP you got from battles, by local date. Reads your own battle_results rows through RLS. Shared by the phone and web apps.
import { localToday } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

export async function loadBattleXp(db: SupabaseClient, me: string, since: Date): Promise<{ date: string; xp: number }[]> {
  const { data, error } = await db.from('battle_results').select('xp_awarded, created_at')
    .eq('user_id', me).gte('created_at', since.toISOString()).order('created_at').limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ date: localToday(new Date(r.created_at)), xp: r.xp_awarded }));
}
