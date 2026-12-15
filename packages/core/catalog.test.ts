import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG, CATEGORIES, HIDE_MANUAL_ONLY, PICKABLE, byCategory, cameraSupported, canSaveCameraSet, findExercise, isPickable, parseManualAmount } from './catalog.ts';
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

test('byCategory: every pickable exercise exactly once, category order, no empty groups', () => {
  const groups = byCategory();
  const order = CATEGORIES.map((c) => c.id);
  const ids = groups.map((g) => g.id);
  assert.deepEqual(ids, order.filter((id) => ids.includes(id)), 'category order kept');
  const listed = groups.flatMap((g) => g.items.map((e) => e.id));
  assert.equal(new Set(listed).size, listed.length, 'no duplicates');
  assert.deepEqual(listed.sort(), PICKABLE.map((e) => e.id).sort());
  assert.ok(groups.every((g) => g.items.length > 0));
});

test('manual-only exercises are hidden from the picker but still resolve for old data and links', () => {
  assert.equal(HIDE_MANUAL_ONLY, true);
  const hidden = CATALOG.filter((e) => !isPickable(e));
  assert.ok(hidden.length > 0 && hidden.every((e) => e.camera === 'none'), 'only camera none is hidden');
  assert.ok(PICKABLE.every((e) => e.camera === 'full' || e.camera === 'basic'));
  const shown = new Set(byCategory().flatMap((g) => g.items.map((e) => e.id)));
  for (const e of hidden) {
    assert.ok(!shown.has(e.id), `${e.id} not in the picker`);
    assert.equal(findExercise(e.id), e, `${e.id} still found for history, streaks, plans, battles`);
    assert.equal(e.dbId, null, `${e.id} has no DB row, so no saved data depends on it`);
  }
  assert.equal(CATALOG.length, PICKABLE.length + hidden.length, 'nothing deleted');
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
