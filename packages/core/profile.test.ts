import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOnboarding } from './profile.ts';

const good = { goal: 'build_muscle', level: 'beginner', weight: '78.4', height: '175', age: '24' };

test('accepts valid input and parses numbers', () => {
  const r = parseOnboarding(good);
  assert.ok(r.ok);
  assert.deepEqual(r.value, { goal: 'build_muscle', level: 'beginner', weight_kg: 78.4, height_cm: 175, age: 24 });
});

test('accepts a comma decimal (78,4)', () => {
  const r = parseOnboarding({ ...good, weight: '78,4' });
  assert.ok(r.ok && r.value.weight_kg === 78.4);
});

test('rejects empty, out of range, non-numeric, fractional age, unknown enums', () => {
  const r = parseOnboarding({ goal: 'fly', level: '', weight: '', height: '9000', age: '24.5' });
  assert.ok(!r.ok);
  assert.deepEqual(Object.keys(r.errors).sort(), ['age', 'goal', 'height', 'level', 'weight']);
  assert.ok(!parseOnboarding({ ...good, weight: 'abc' }).ok);
  assert.ok(!parseOnboarding({ ...good, age: '12' }).ok);
});
