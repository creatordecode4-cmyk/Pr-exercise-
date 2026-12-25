import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onboardingWrites, parseDetails, parseOnboarding, profileEdit } from './profile.ts';
import { AGE_GATE_TEXT } from './legal.ts';

const good = { goal: 'build_muscle', level: 'beginner', sex: 'unspecified', pace: 'steady', weight: '78.4', height: '175', age: '24' };

test('accepts valid input and parses numbers', () => {
  const r = parseOnboarding(good);
  assert.ok(r.ok);
  assert.deepEqual(r.value, { goal: 'build_muscle', level: 'beginner', sex: 'unspecified', weight_kg: 78.4, height_cm: 175, age: 24 });
  assert.deepEqual(r.plan, { pace: 'steady', equipment: [] }, 'no equipment by default');
});

test('accepts a comma decimal (78,4)', () => {
  const r = parseOnboarding({ ...good, weight: '78,4' });
  assert.ok(r.ok && r.value.weight_kg === 78.4);
});

test('rejects empty, out of range, non-numeric, fractional age, unknown enums', () => {
  const r = parseOnboarding({ goal: 'fly', level: '', sex: 'robot', pace: 'warp', weight: '', height: '9000', age: '24.5' });
  assert.ok(!r.ok);
  assert.deepEqual(Object.keys(r.errors).sort(), ['age', 'goal', 'height', 'level', 'pace', 'sex', 'weight']);
  assert.ok(!parseOnboarding({ ...good, weight: 'abc' }).ok);
  assert.ok(!parseOnboarding({ ...good, age: '12' }).ok);
});

test('pull-up bar only when explicitly true', () => {
  const r = parseOnboarding({ ...good, pullupBar: true });
  assert.ok(r.ok && r.plan.equipment[0] === 'pullup_bar');
});

test('age gate: 15 gets the age message, 16 passes', () => {
  const r = parseOnboarding({ ...good, age: '15' });
  assert.ok(!r.ok && r.errors.age === AGE_GATE_TEXT);
  assert.ok(parseOnboarding({ ...good, age: '16' }).ok);
  const junk = parseOnboarding({ ...good, age: 'abc' });
  assert.ok(!junk.ok && junk.errors.age !== AGE_GATE_TEXT);
});

test('onboardingWrites: same rows on phone and web, onboarded_at only when valid', () => {
  const input = { goal: 'lose_fat', level: 'beginner', sex: 'female', pace: 'fast', pullupBar: true, weight: '61,5', height: '165', age: '22' };
  const now = new Date('2026-12-12T10:00:00Z');
  const w = onboardingWrites(input, 'user-1', now);
  assert.ok(w.ok);
  assert.equal(w.plan.user_id, 'user-1');
  assert.equal(w.plan.pace, 'fast');
  assert.deepEqual(w.plan.equipment, ['pullup_bar']);
  assert.ok(Object.keys(w.plan.loads).length > 0, 'starting loads for the level');
  assert.match(w.plan.start_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(w.profile, { goal: 'lose_fat', level: 'beginner', sex: 'female', weight_kg: 61.5, height_cm: 165, age: 22, onboarded_at: now.toISOString() });
  const young = onboardingWrites({ ...input, age: '15' }, 'user-1', now);
  assert.ok(!young.ok && young.errors.age === AGE_GATE_TEXT, '16+ rule');
});

test('profileEdit: same validation as onboarding, pace/equipment only when changed, never start date or loads', () => {
  const input = { goal: 'lose_fat', level: 'beginner', sex: 'male', pace: 'steady', pullupBar: false, weight: '82', height: '176', age: '27' };
  const same = profileEdit(input, { pace: 'steady', equipment: [] });
  assert.ok(same.ok);
  if (same.ok) {
    assert.equal(same.pace, null);
    assert.equal(same.equipment, null);
    assert.deepEqual(Object.keys(same.profile).sort(), ['age', 'goal', 'height_cm', 'level', 'sex', 'weight_kg']);
  }
  const changed = profileEdit({ ...input, pace: 'fast', pullupBar: true }, { pace: 'steady', equipment: [] });
  assert.ok(changed.ok && changed.pace === 'fast' && changed.equipment?.[0] === 'pullup_bar');
  const young = profileEdit({ ...input, age: '15' }, { pace: 'steady', equipment: [] });
  assert.ok(!young.ok && young.errors.age === AGE_GATE_TEXT);
});

test('parseDetails: name and username limits match the database', () => {
  const ok = parseDetails({ name: '  Rohan   K ', username: '@Rohan_27' });
  assert.deepEqual(ok, { ok: true, value: { display_name: 'Rohan K', username: 'rohan_27' } });
  const bad = parseDetails({ name: ' ', username: 'ro' });
  assert.ok(!bad.ok && bad.errors.name && bad.errors.username);
  assert.ok(!parseDetails({ name: 'x'.repeat(41), username: 'rohan' }).ok);
  assert.ok(!parseDetails({ name: 'Rohan', username: 'ro han' }).ok);
});

test('greetName: first word only, trimmed, null when empty, long words cut', async () => {
  const { greetName, initialOf } = await import('./profile.ts');
  assert.equal(greetName('Anshsrivastava Edit'), 'Anshsrivastava');
  assert.equal(greetName('  Priya   Sharma '), 'Priya');
  assert.equal(greetName(''), null);
  assert.equal(greetName('   '), null);
  assert.equal(greetName(null), null);
  assert.equal(greetName('Abcdefghijklmnopqrstuvwxyz'), 'Abcdefghijklmnopq…');
  assert.equal(initialOf('anshsrivastava Edit'), 'A');
  assert.equal(initialOf('', 'rohan'), 'R');
  assert.equal(initialOf(null, null), null);
});

test('stepError: one question at a time, same rules (16+ on the age question)', async () => {
  const { ONBOARDING_STEPS, stepError } = await import('./profile.ts');
  const empty = { weight: '', height: '', age: '' };
  assert.deepEqual([...ONBOARDING_STEPS], ['goal', 'level', 'pace', 'pullupBar', 'sex', 'weight', 'height', 'age']);
  assert.equal(stepError(empty, 'goal'), 'Pick a goal');
  assert.equal(stepError({ ...empty, goal: 'lose_fat' }, 'goal'), null, 'later questions are not checked yet');
  assert.equal(stepError(empty, 'pullupBar'), null);
  assert.equal(stepError({ ...empty, age: '15' }, 'age'), AGE_GATE_TEXT);
  assert.equal(stepError({ ...empty, age: '16' }, 'age'), null);
});

test('goal and level answers: the shown words, their order, and Beginner by default', async () => {
  const { GOALS, GOAL_LABELS, LEVELS, LEVEL_LABELS, NEW_USER_FORM, stepError } = await import('./profile.ts');
  assert.deepEqual(GOALS.map((g) => GOAL_LABELS[g]), ['Gain muscle / weight', 'Lose fat', 'Stay fit (maintain)']);
  assert.deepEqual([...GOALS].sort(), ['build_muscle', 'get_fit', 'lose_fat'], 'stored IDs match the database CHECK');
  assert.deepEqual(LEVELS.map((l) => LEVEL_LABELS[l]), ['Just starting (Beginner)', 'Training a few months (Intermediate)', 'Training 1+ year (Advanced)']);
  assert.equal(NEW_USER_FORM.level, 'beginner');
  assert.equal(stepError(NEW_USER_FORM, 'level'), null);
  assert.equal(stepError(NEW_USER_FORM, 'goal'), 'Pick a goal', 'the goal is never picked for you');
});
