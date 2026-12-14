import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSaveCameraSet, findExercise } from '../../../../packages/core/catalog.ts';
import { exerciseForPage, loadVariant, saveVariant, VARIANT_EXERCISE, VARIANTS, variantOf } from './variant.ts';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

test('variant: only push-up and knee push-up have the chooser', () => {
  assert.equal(variantOf('pushup'), 'full');
  assert.equal(variantOf('knee_pushup'), 'knee');
  assert.equal(variantOf('wide_pushup'), null);
  assert.equal(variantOf('squat'), null);
});

test('variant: the last choice is remembered; full push-up by default', () => {
  const s = mem();
  assert.equal(loadVariant(s), 'full');
  assert.equal(exerciseForPage('pushup', s), 'pushup');
  saveVariant(s, 'knee');
  assert.equal(loadVariant(s), 'knee');
  assert.equal(exerciseForPage('pushup', s), 'knee_pushup');
  assert.equal(exerciseForPage('knee_pushup', mem()), 'knee_pushup', 'a direct link stays the knee push-up');
  assert.equal(exerciseForPage('squat', s), 'squat');
  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(loadVariant(broken), 'full');
  assert.doesNotThrow(() => saveVariant(broken, 'knee'));
});

test('variant: choosing Knee push-up gives the practice exercise (never saved, no XP); Full says knees off the floor', () => {
  const knee = findExercise(VARIANT_EXERCISE.knee)!;
  assert.equal(canSaveCameraSet(knee), false);
  assert.equal(knee.referee, 'knee_pushup');
  assert.equal(canSaveCameraSet(findExercise(VARIANT_EXERCISE.full)!), true);
  assert.equal(VARIANTS.find((v) => v.id === 'full')!.note, 'Knees must stay off the floor.');
});
