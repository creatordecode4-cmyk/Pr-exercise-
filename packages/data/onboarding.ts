// Shared by the phone and web apps: saves onboarding with the user's own session (RLS: own plan row, own profile row).
import { onboardingWrites, type OnboardingInput } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

export type OnboardingErrors = Partial<Record<keyof OnboardingInput | 'form', string>>;

/** Validates, then writes the plan first and the profile last: onboarded_at is only set once the plan exists,
 *  so a failed plan write never leaves a "finished" user without a plan. On failure the caller keeps the form. */
export async function saveOnboarding(db: SupabaseClient, userId: string, input: OnboardingInput): Promise<OnboardingErrors | null> {
  const w = onboardingWrites(input, userId);
  if (!w.ok) return w.errors;
  const plan = await db.from('transformation_plans').upsert(w.plan, { onConflict: 'user_id' });
  if (plan.error) return { form: `Could not save your plan: ${plan.error.message}` };
  const { error } = await db.from('profiles').update(w.profile).eq('id', userId);
  if (error) return { form: `Could not save: ${error.message}` };
  return null;
}
