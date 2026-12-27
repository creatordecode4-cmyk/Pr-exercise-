import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { saveAnswers } from './answers.ts';

type Reply = { data: { id: string }[] | null; error: { code?: string; message: string } | null };
/** A fake profiles table: records each update and answers with the replies in order. */
const fake = (...replies: Reply[]) => {
  const sent: { row: Record<string, unknown>; id: string }[] = [];
  const db = { from: (t: string) => ({ update: (row: Record<string, unknown>) => ({ eq: (c: string, id: string) => ({ select: async () => {
    assert.deepEqual([t, c], ['profiles', 'id']); sent.push({ row, id }); return replies[sent.length - 1];
  } }) }) }) } as unknown as SupabaseClient;
  return { db, sent };
};
const ok: Reply = { data: [{ id: 'u' }], error: null };
const missing: Reply = { data: null, error: { code: 'PGRST204', message: "Could not find the 'answers_at' column of 'profiles' in the schema cache" } };
const A = { goal: 'lose_fat', level: 'beginner', days: 4, targetKg: 70 } as const;

test('goal, level and days go to the own row; the target weight is never sent', async () => {
  const f = fake(ok);
  assert.equal(await saveAnswers(f.db, 'u', A, 'now'), 'all');
  assert.deepEqual(f.sent, [{ id: 'u', row: { goal: 'lose_fat', level: 'beginner', training_days: 4, answers_at: 'now' } }]);
});

test('migration not applied: goal and level are still saved, and it says the days were not', async () => {
  const f = fake(missing, ok);
  assert.equal(await saveAnswers(f.db, 'u', A, 'now'), 'goal');
  assert.deepEqual(f.sent[1].row, { goal: 'lose_fat', level: 'beginner' });
});

test('unknown days are left alone; a skip stores only the time', async () => {
  const f = fake(ok, ok);
  await saveAnswers(f.db, 'u', { ...A, days: null }, 'now');
  await saveAnswers(f.db, 'u', null, 'now');
  assert.deepEqual(f.sent.map((s) => Object.keys(s.row)), [['goal', 'level', 'answers_at'], ['answers_at']]);
});

test('no false success: an error or no confirmed row throws', async () => {
  await assert.rejects(saveAnswers(fake({ data: null, error: { message: 'offline' } }).db, 'u', A, 'now'), /offline/);
  await assert.rejects(saveAnswers(fake({ data: [], error: null }).db, 'u', A, 'now'), /did not confirm/);
  await assert.rejects(saveAnswers(fake(missing).db, 'u', null, 'now'), /answers_at/, 'a skip has nothing else to save');
});
