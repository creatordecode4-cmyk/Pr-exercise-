// Battle replay data. Rep timing comes from battle_replay(): your reps always, the opponent's only once judged.
import type { ReplayRep } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

export type BattleResult = { user_id: string; valid_reps: number; form_score: number | null; depth: number | null; xp_awarded: number; xp_due: number };

export async function loadReplay(db: SupabaseClient, battleId: string) {
  const [reps, results] = await Promise.all([
    db.rpc('battle_replay', { p_battle: battleId }),
    db.from('battle_results').select('user_id, valid_reps, form_score, depth, xp_awarded, xp_due').eq('battle_id', battleId),
  ]);
  if (reps.error) throw new Error(reps.error.message);
  if (results.error) throw new Error(results.error.message);
  return { reps: (reps.data ?? []) as ReplayRep[], results: (results.data ?? []) as BattleResult[] };
}
