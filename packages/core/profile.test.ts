import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOnboarding } from './profile.ts';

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
