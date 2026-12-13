import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG, CATEGORIES, byCategory, cameraSupported, canSaveCameraSet, findExercise, parseManualAmount } from './catalog.ts';
import { EXERCISES, REFEREES } from './referee/index.ts';

const REQUIRED = [
  // push-ups
  'pushup', 'wide_pushup', 'diamond_pushup', 'incline_pushup', 'decline_pushup', 'pike_pushup', 'archer_pushup', 'knuckle_pushup', 'wall_pushup',
  // dips
  'bench_dips', 'chair_dips', 'parallel_dips', 'assisted_dips',
  // pull
  'pullup', 'chin_up', 'wide_pullup', 'neutral_pullup', 'australian_row', 'negative_pullup',
  // legs, core, cardio basics
  'squat', 'reverse_lunge', 'glute_bridge', 'plank', 'sit_up', 'crunch', 'leg_raise', 'mountain_climber', 'burpee', 'jumping_jack',
];

test('catalog has every exercise the product owner asked for', () => {
  for (const id of REQUIRED) assert.ok(findExercise(id), `missing ${id}`);
});

test('every entry is complete: unique id, real category, how-to, 2-3 cues, muscles', () => {
  const ids = new Set<string>();
  const cats = new Set(CATEGORIES.map((c) => c.id));
  for (const e of CATALOG) {
    assert.ok(!ids.has(e.id), `duplicate ${e.id}`);
    ids.add(e.id);
    assert.match(e.id, /^[a-z0-9_]+$/, e.id);
    assert.ok(cats.has(e.category), `${e.id} category`);
    assert.ok(['none', 'bar', 'chair'].includes(e.equipment), `${e.id} equipment`);
    assert.ok(['Easy', 'Medium', 'Hard'].includes(e.difficulty), `${e.id} difficulty`);
    assert.ok(e.muscles.length >= 1, `${e.id} muscles`);
    assert.ok(e.howTo.length > 20 && e.howTo.length <= 160, `${e.id} how-to is one line`);
    assert.ok(e.cues.length >= 2 && e.cues.length <= 3, `${e.id} 2-3 cues`);
    assert.ok(e.cameraNote.length > 10, `${e.id} camera note`);
  }
});

test('camera flag matches a real referee; manual ones have none', () => {
  for (const e of CATALOG) {
    if (cameraSupported(e)) assert.ok(e.referee && REFEREES[e.referee], `${e.id} -> referee ${e.referee}`);
    else assert.equal(e.referee, null, `${e.id} has no camera, so no referee`);
  }
});

test('dbId only names rows that exist in the exercises table (the 6 seeded ids)', () => {
  for (const e of CATALOG) if (e.dbId) assert.ok(EXERCISES[e.dbId], `${e.id} dbId ${e.dbId}`);
});

test('only fully judged exercises with a database row are saved; best-effort never is', () => {
  const saved = CATALOG.filter(canSaveCameraSet).map((e) => e.id).sort();
  assert.deepEqual(saved, ['diamond_pushup', 'plank', 'pushup', 'squat']);
  assert.equal(canSaveCameraSet(findExercise('pullup')!), false, 'pull-up has a row but the camera is best effort');
  assert.equal(canSaveCameraSet(findExercise('wide_pushup')!), false, 'no database row yet');
});

test('byCategory keeps every exercise exactly once, in category order', () => {
  const groups = byCategory();
  assert.deepEqual(groups.map((g) => g.id), CATEGORIES.map((c) => c.id));
  assert.equal(groups.reduce((n, g) => n + g.items.length, 0), CATALOG.length);
  assert.ok(groups.every((g) => g.items.length > 0));
});

test('parseManualAmount: whole numbers in range only', () => {
  assert.deepEqual(parseManualAmount(' 12 ', 'reps'), { ok: true, value: 12 });
  assert.equal(parseManualAmount('0', 'reps').ok, false);
  assert.equal(parseManualAmount('501', 'reps').ok, false);
  assert.equal(parseManualAmount('2.5', 'reps').ok, false);
  assert.equal(parseManualAmount('-3', 'reps').ok, false);
  assert.equal(parseManualAmount('abc', 'time').ok, false);
  assert.deepEqual(parseManualAmount('90', 'time'), { ok: true, value: 90 });
  assert.equal(parseManualAmount('3601', 'time').ok, false);
});
