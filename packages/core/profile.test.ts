import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onboardingWrites, parseOnboarding } from './profile.ts';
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
