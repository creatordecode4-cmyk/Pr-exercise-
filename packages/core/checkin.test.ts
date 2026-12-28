import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkInSteps, mergeAnswers, parseCheckIn, parseTarget, savedNote, targetLine, trainedDays, withEdit, type CheckIn } from './checkin.ts';
import type { Profile } from './types.ts';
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

// ---------- the account and the phone together ----------
const T1 = '2026-12-26T10:00:00.000Z', T2 = '2026-12-26T12:00:00+00:00', T3 = '2026-12-26T14:00:00.000Z';
const acct = (over: Partial<Profile> = {}): Profile => ({ id: 'u', display_name: null, avatar_url: null, goal: 'lose_fat', level: 'beginner', ...adult, sex: null, onboarded_at: T1, ...over });
const done = { training_days: 4, answers_at: T2 };

test('asked once: a reinstall or a new phone never asks an account that has answers', () => {
  assert.deepEqual(mergeAnswers(acct(done), null), { ask: false, push: false, answers: { goal: 'lose_fat', level: 'beginner', days: 4, targetKg: null } });
  assert.deepEqual(mergeAnswers(acct(), null), { ask: false, push: false, answers: { goal: 'lose_fat', level: 'beginner', days: null, targetKg: null } }, 'the reported bug: onboarded account, new phone, migration not applied');
  assert.equal(mergeAnswers(acct({ goal: null }), null).ask, true, 'nothing on the account, nothing here');
  assert.equal(mergeAnswers(acct({ goal: null, answers_at: T2 }), null).ask, false, 'skipped on another phone');
  assert.equal(mergeAnswers(acct({ goal: null }), { at: T1, answers: null }).ask, false, 'skipped on this phone');
});

test('answers kept on the phone by the old app version go up; newer account answers win', () => {
  const old = { at: T1, answers: { ...A, goal: 'get_fit' as const, days: 6 } };
  const before = mergeAnswers(acct(), old);
  assert.deepEqual([before.answers?.goal, before.answers?.days, before.push], ['get_fit', 6, true]);
  const later = mergeAnswers(acct(done), old);
  assert.deepEqual([later.answers?.goal, later.answers?.days, later.push], ['lose_fat', 4, false], 'answered on another phone since');
});

test('training days wait on the phone until the account has a place for them, then go up once', () => {
  const rec = { at: T3, answers: { ...A, days: 5 }, synced: 'goal' as const };
  assert.deepEqual([mergeAnswers(acct(), rec).answers?.days, mergeAnswers(acct(), rec).push], [5, false], 'no column yet');
  assert.deepEqual([mergeAnswers(acct(done), rec).answers?.days, mergeAnswers(acct(done), rec).push], [5, true]);
  assert.equal(mergeAnswers(acct({ training_days: 5, answers_at: T3 }), rec).push, false, 'arrived');
  const all = mergeAnswers(acct({ ...done, goal: 'get_fit' }), { ...rec, synced: 'all' });
  assert.deepEqual([all.answers?.goal, all.answers?.days, all.push], ['get_fit', 4, false], 'account changed elsewhere: it wins');
});

test('target weight comes from the phone only, for the same goal and adults only', () => {
  const rec = { at: T1, answers: A, synced: 'all' as const };
  assert.equal(mergeAnswers(acct(done), rec).answers?.targetKg, 70);
  assert.equal(mergeAnswers(acct({ ...done, goal: 'build_muscle' }), rec).answers?.targetKg, null);
  assert.equal(mergeAnswers(acct({ ...done, age: 16 }), rec).answers?.targetKg, null);
});

test('stored record: days may be unknown, synced survives, an unknown flag is dropped', () => {
  assert.deepEqual(parseCheckIn({ ...rec({ ...A, days: null }), synced: 'goal' }, adult), { ...rec({ ...A, days: null }), synced: 'goal' });
  assert.deepEqual(parseCheckIn({ ...rec(A), synced: 'yes' }, adult), rec(A));
  assert.equal(withEdit({ ...A, days: null }, { goal: 'lose_fat', level: 'beginner', days: 5 }).days, null, 'never told: the pace keeps deciding');
});

test('the saved message says only what happened', () => {
  assert.match(savedNote('all', true, A).text, /Saved to your account.*stays on this phone only/);
  assert.match(savedNote('goal', true, { ...A, targetKg: null }).text, /Training days are on this phone for now\.$/);
  assert.equal(savedNote('goal', false, A).ok, false);
  assert.equal(savedNote('all', false, A).ok, false, 'target weight lost');
  assert.equal(savedNote('all', false, { ...A, targetKg: null }).ok, true);
});
