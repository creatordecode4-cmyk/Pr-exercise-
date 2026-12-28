import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { deleteFood } from './food.ts';

/** A fake server that confirms at most `rows` rows per delete. */
const fake = (rows: number, error: { message: string } | null = null) => {
  const calls: [string, string[]][] = [];
  const db = { from: (t: string) => ({ delete: () => ({ in: (_: string, ids: string[]) => ({ select: async () => {
    calls.push([t, ids]); return { data: error ? null : ids.slice(0, rows).map((id) => ({ id })), error };
  } }) }) }) } as unknown as SupabaseClient;
  return { db, calls };
};

test('delete: whole meals and single rows, nothing sent for an empty list', async () => {
  const f = fake(9);
  await deleteFood(f.db, { meals: ['m1', 'm2'], items: ['r1'] });
  await deleteFood(f.db, { meals: ['m3'], items: [] });
  assert.deepEqual(f.calls, [['meals', ['m1', 'm2']], ['meal_items', ['r1']], ['meals', ['m3']]]);
});

test('delete: an error or a missing row is never a success', async () => {
  await assert.rejects(deleteFood(fake(9, { message: 'offline' }).db, { meals: ['m1'], items: [] }), /offline/);
  await assert.rejects(deleteFood(fake(1).db, { meals: ['m1', 'm2'], items: [] }), /did not confirm/);
});
