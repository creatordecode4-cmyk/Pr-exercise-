import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkInSteps, parseCheckIn, parseTarget, targetLine, trainedDays, withEdit, type CheckIn } from './checkin.ts';
import { dailyTargets, UNDER_18_NO_CUT } from './nutrition.ts';

const adult = { age: 25, weight_kg: 78, height_cm: 175 };
const A: CheckIn = { goal: 'lose_fat', targetKg: 70, level: 'beginner', days: 4 };
const rec = (answers: unknown) => ({ at: '2026-12-26T10:00:00Z', answers });

test('target weight is asked only of adults with a known age and weight', () => {
  assert.deepEqual(checkInSteps(adult), ['goal', 'target', 'level', 'days']);
  assert.deepEqual(checkInSteps({ ...adult, age: 18 }), ['goal', 'target', 'level', 'days']);
  for (const b of [{ ...adult, age: 17 }, { ...adult, age: null }, { ...adult, weight_kg: null }]) assert.deepEqual(checkInSteps(b), ['goal', 'level', 'days']);
});

test('target weight must fit the goal and never be underweight', () => {
  const bad = (raw: string, goal: CheckIn['goal'], b = adult) => { const r = parseTarget(raw, goal, b); assert.equal(r.ok, false, `${raw} ${goal}`); return r.ok ? '' : r.error; };
  assert.deepEqual(parseTarget('70,5', 'lose_fat', adult), { ok: true, kg: 70.5 });
  assert.deepEqual(parseTarget('82', 'build_muscle', adult), { ok: true, kg: 82 });
  assert.deepEqual(parseTarget('77', 'get_fit', adult), { ok: true, kg: 77 });
  for (const raw of ['', 'abc', '10', '400', '-5']) bad(raw, 'lose_fat');
  assert.match(bad('78', 'lose_fat'), /less than your weight now \(78 kg\)/);
  assert.match(bad('78', 'build_muscle'), /more than/);
  assert.match(bad('70', 'get_fit'), /about the same/);
  assert.match(bad('55', 'lose_fat'), /lowest healthy weight is about 56\.7 kg/);
  assert.match(bad('54', 'lose_fat', { ...adult, weight_kg: 55 }), /not healthy/);
  assert.equal(parseTarget('54', 'build_muscle', { ...adult, weight_kg: 50 }).ok, true, 'gaining from underweight is fine');
});

test('stored answers: broken = ask again, skipped = never again, under 18 loses the target', () => {
  for (const v of [null, 'x', {}, rec(undefined), rec({ ...A, days: 2 }), rec({ ...A, goal: 'x' }), { answers: A }]) assert.equal(parseCheckIn(v, adult), null);
  assert.deepEqual(parseCheckIn(rec(null), adult), rec(null));
  assert.deepEqual(parseCheckIn(rec(A), adult), rec(A));
  assert.equal(parseCheckIn(rec(A), { ...adult, age: 16 })!.answers!.targetKg, null);
});

test('a later edit wins; a new goal drops the old target', () => {
  assert.deepEqual(withEdit(A, { goal: 'lose_fat', level: 'advanced', days: null }), { ...A, level: 'advanced' });
  assert.deepEqual(withEdit(A, { goal: 'get_fit', level: 'beginner', days: 5 }), { goal: 'get_fit', level: 'beginner', days: 5, targetKg: null });
});

test('target line', () => {
  assert.equal(targetLine(A, 78), 'Target 70 kg · 8 kg to go');
  assert.equal(targetLine(A, 70), 'Target 70 kg');
  assert.equal(targetLine({ ...A, targetKg: null }, 78), null);
});

test('days trained this week: different days, Monday to today', () => {
  const s = (at: string) => ({ at }) as Parameters<typeof trainedDays>[0][number];
  const now = new Date(2026, 11, 26, 12); // a Saturday
  const day = (d: number, h = 9) => s(new Date(2026, 11, d, h).toISOString());
  assert.equal(trainedDays([day(20), day(21), day(21, 18), day(24), day(26)], now), 3);
  assert.equal(trainedDays([], now), 0);
});

test('calories: days change maintenance, 6 and 7 count as 5; under 18 never gets a cut', () => {
  const p = { weightKg: 78, heightCm: 175, age: 25, sex: 'male', goal: 'get_fit', pace: 'steady' } as const;
  assert.deepEqual(dailyTargets({ ...p, days: 4 }), dailyTargets(p));
  assert.ok(dailyTargets({ ...p, days: 5 }).kcal > dailyTargets({ ...p, days: 3 }).kcal);
  for (const days of [6, 7]) assert.equal(dailyTargets({ ...p, days }).kcal, dailyTargets({ ...p, days: 5 }).kcal);
  for (let days = 3; days <= 7; days++) {
    const t = dailyTargets({ ...p, age: 17, goal: 'lose_fat', days });
    assert.ok(Math.abs(t.kcal - t.maintenance) <= 5 && t.warnings.includes(UNDER_18_NO_CUT), `${days} days`);
  }
});
