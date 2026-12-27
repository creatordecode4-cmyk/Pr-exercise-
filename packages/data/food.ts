// Meals with their items, read through RLS. Shared by the phone and web apps.
import { itemFromRow, mealEdits, type MealItem, type MealLabel, type MealRow } from '@pr/core';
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

export type SavedMeal = { id: string; label: MealLabel; items: MealItem[] };

/** One logged meal with its rows, ready to edit. null = it is not there any more. */
export async function loadMeal(db: SupabaseClient, id: string): Promise<SavedMeal | null> {
  const { data, error } = await db.from('meals')
    .select('id, label, meal_items (id, name, grams, kcal, protein_g, carbs_g, fat_g)').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { id: data.id as string, label: data.label as MealLabel, items: (data.meal_items as Parameters<typeof itemFromRow>[0][]).map(itemFromRow) } : null;
}

const NOT_ALL_SAVED = 'The server did not save every change.';
/** Part of an edit may be saved: load the meal again before trying more. Any other error = nothing was changed. */
export class PartlySaved extends Error {}

/**
 * Saves an edited meal (own rows, RLS). Several writes, not one transaction: PartlySaved = load the meal again and
 * show what the server really has. Removed rows go last, so a failure never loses food.
 */
export async function updateMeal(db: SupabaseClient, before: SavedMeal, label: MealLabel, items: MealItem[]): Promise<void> {
  const w = mealEdits(items, before.items.map((i) => i.key));
  const check = (r: { data: unknown[] | null; error: { message: string } | null }, rows: number) => {
    if (r.error) throw new Error(r.error.message);
    if (r.data?.length !== rows) throw new Error(NOT_ALL_SAVED);
  };
  const own = (r: object) => ({ ...r, meal_id: before.id });
  check(await db.from('meals').update({ label }).eq('id', before.id).select('id'), 1);
  try {
    if (w.update.length) check(await db.from('meal_items').upsert(w.update.map(own)).select('id'), w.update.length);
    if (w.insert.length) check(await db.from('meal_items').insert(w.insert.map(own)).select('id'), w.insert.length);
    if (w.remove.length) check(await db.from('meal_items').delete().in('id', w.remove).select('id'), w.remove.length);
  } catch (e) {
    throw new PartlySaved(e instanceof Error ? e.message : String(e));
  }
}

/** Deletes a meal and its rows. Done only when the server confirms it. */
export async function deleteMeal(db: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await db.from('meals').delete().eq('id', id).select('id');
  if (error) throw new Error(error.message);
  if (data?.length !== 1) throw new Error('The server did not confirm. Refresh and check if the meal is still there.');
}
