// Profile and account writes, shared by the phone and web apps. All use the user's own session (RLS: own rows only);
// account deletion is the delete-account Edge Function, which holds the service key on the server, never in an app.
// A save only counts when the server confirms the row it changed.
import { DEFAULT_PREFS, friendlyError, parseDetails, profileEdit, type OnboardingInput, type Profile, type PushPrefs } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setPace, type PlanRow } from './journey';

const NOT_SAVED = 'The server did not confirm the change. Try again.';
type Errors<K extends string> = Partial<Record<K | 'form', string>>;

/** Goal, level, pace, equipment, body stats. Same validation as onboarding; keeps the plan's start date and loads. */
export async function saveProfileEdit(db: SupabaseClient, profile: Profile, plan: PlanRow, input: OnboardingInput): Promise<Errors<keyof OnboardingInput> | null> {
  const w = profileEdit(input, plan);
  if (!w.ok) return w.errors;
  const p = await db.from('profiles').update(w.profile).eq('id', profile.id).select('id');
  if (p.error) return { form: `Could not save: ${p.error.message}` };
  if (p.data?.length !== 1) return { form: NOT_SAVED };
  if (w.equipment) {
    const e = await db.from('transformation_plans').update({ equipment: w.equipment }).eq('id', plan.id).select('id');
    if (e.error) return { form: `Saved your profile, but not your equipment: ${e.error.message}` };
    if (e.data?.length !== 1) return { form: NOT_SAVED };
  }
  // A new pace re-plans the rest of this week (past days and today stay), exactly like the phone app.
  if (w.pace) {
    try { await setPace(db, { ...plan, equipment: w.equipment ?? plan.equipment }, w.pace, { ...profile, ...w.profile }); }
    catch (e) { return { form: `Saved your profile, but not your pace: ${friendlyError(e)}` }; }
  }
  return null;
}

/** Display name and username. A taken username gets a plain sentence instead of the database's text. */
export async function saveDetails(db: SupabaseClient, userId: string, input: { name: string; username: string }): Promise<Errors<'name' | 'username'> | null> {
  const d = parseDetails(input);
  if (!d.ok) return d.errors;
  const { data, error } = await db.from('profiles').update(d.value).eq('id', userId).select('id');
  if (error) return /username/i.test(error.message) && /duplicate|unique/i.test(error.message)
    ? { username: 'That username is taken. Try another.' } : { form: `Could not save: ${error.message}` };
  return data?.length === 1 ? null : { form: NOT_SAVED };
}

/** Phone notification settings. No row yet = defaults. */
export async function loadPushPrefs(db: SupabaseClient, userId: string): Promise<PushPrefs> {
  const { data, error } = await db.from('notification_prefs').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  const { user_id: _u, updated_at: _t, ...row } = (data ?? {}) as Partial<PushPrefs> & { user_id?: string; updated_at?: string };
  return { ...DEFAULT_PREFS, ...row };
}

export async function savePushPrefs(db: SupabaseClient, userId: string, prefs: PushPrefs): Promise<void> {
  const { data, error } = await db.from('notification_prefs').upsert({ user_id: userId, ...prefs }).select('user_id');
  if (error) throw new Error(error.message);
  if (data?.length !== 1) throw new Error(NOT_SAVED);
}

/** Feedback to the team (send_feedback: 5 a day). The function returns nothing; no error = stored. */
export async function sendFeedback(db: SupabaseClient, body: string, platform: 'ios' | 'android' | 'web', appVersion?: string) {
  const text = body.trim();
  if (!text) throw new Error('Write a message first.');
  const { error } = await db.rpc('send_feedback', { p_body: text.slice(0, 2000), p_app_version: appVersion ?? null, p_platform: platform });
  if (error) throw new Error(error.message);
}

/** Deletes the account and all its data (delete-account Edge Function). Done only when it answers { ok: true }. */
export async function deleteAccount(db: SupabaseClient): Promise<void> {
  const { data, error } = await db.functions.invoke('delete-account', { body: { confirm: 'DELETE' } });
  if (error) {
    // The function answers with a sentence in { error }; fall back to the client's text.
    const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(typeof body?.error === 'string' ? body.error : error.message);
  }
  if (data?.ok !== true) throw new Error('The server did not confirm the deletion. Your account may still exist; try again.');
}
