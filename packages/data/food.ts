// Meals with their items, read through RLS. Shared by the phone and web apps.
import type { MealRow } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

export type { MealRow } from '@pr/core';

/** Meals eaten at or after `since` (a local midnight), oldest first. */
export async function loadMeals(db: SupabaseClient, since: Date): Promise<MealRow[]> {
  const { data, error } = await db
    .from('meals')
    .select('id, label, eaten_at, meal_items (name, kcal, protein_g, carbs_g, fat_g)')
    .gte('eaten_at', since.toISOString())
    .order('eaten_at', { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  return (data ?? []) as MealRow[];
}

/** Local midnight `daysBack` days ago. */
export function midnight(daysBack = 0): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysBack);
  return d;
}
