// Camera sets: start a server session, upload rep results only (never video), then finish_session decides XP.
// Same flow as the phone app (apps/mobile/src/lib/sets.ts). The server re-checks every rep: time cap
// (0.8 s per rep from the session start), valid flag, form score. A set only counts as saved when
// finish_session answers.
import type { referee } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

export type SetToSave = {
  sessionId: string;
  exerciseId: string;
  reps: referee.RepEvent[];
  flags: referee.IntegrityFlags;
};

export type Saved = { xp: number | null; validReps: number | null; tier: string | null; capped: boolean };

/** Creates the session row. Server time starts here and caps how many reps can earn XP. */
export async function startCameraSet(db: SupabaseClient, exerciseId: string): Promise<string> {
  const { data, error } = await db.from('workout_sessions').insert({ exercise_id: exerciseId }).select('id').single();
  if (error || !data) throw new Error(error?.message ?? 'Could not start the set');
  return data.id as string;
}

/** Uploads the judged reps and finishes the session. Throws with a readable message when not saved. */
export async function saveCameraSet(db: SupabaseClient, set: SetToSave): Promise<Saved> {
  if (set.reps.length) {
    const rows = set.reps.map((r) => ({
      session_id: set.sessionId, rep_no: r.rep_no, valid: r.valid, reason: r.reason, form_score: r.form_score, angles: r.angles, at_ms: r.at_ms ?? null,
    }));
    // A retry after a half-finished upload re-sends rows the server already has: skip those.
    const { error } = await db.from('rep_events').upsert(rows, { onConflict: 'session_id,rep_no', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  const { data, error } = await db.rpc('finish_session', { p_session_id: set.sessionId, p_flags: set.flags });
  if (error) {
    // Finished by an earlier try whose answer got lost: it is saved, the XP is already in.
    if (/already finished/.test(error.message)) return { xp: null, validReps: null, tier: null, capped: false };
    throw new Error(error.message);
  }
  if (!data) throw new Error('The server did not confirm. Check your connection and try again.');
  const r = data as { xp_gained: number; valid_reps: number; tier: string; capped: boolean };
  return { xp: r.xp_gained, validReps: r.valid_reps, tier: r.tier, capped: r.capped };
}
