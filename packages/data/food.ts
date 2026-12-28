// Meals with their items, read through RLS. Shared by the phone and web apps.
import type { MealRow, Removal } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

export type { MealRow } from '@pr/core';

/** Meals eaten at or after `since` (a local midnight), oldest first. */
export async function loadMeals(db: SupabaseClient, since: Date): Promise<MealRow[]> {
  const { data, error } = await db
    .from('meals')
    .select('id, label, eaten_at, meal_items (id, name, grams, kcal, protein_g, carbs_g, fat_g)')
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

/** Deletes whole meals (their rows go with them) and single rows of other meals. Done only when the server confirms every one;
 *  on an error some may be gone: load again and show what the server has. */
export async function deleteFood(db: SupabaseClient, r: Removal): Promise<void> {
  for (const [table, ids] of [['meals', r.meals], ['meal_items', r.items]] as const) {
    if (!ids.length) continue;
    const { data, error } = await db.from(table).delete().in('id', ids).select('id');
    if (error) throw new Error(error.message);
    if (data?.length !== ids.length) throw new Error('The server did not confirm the delete.');
  }
}
