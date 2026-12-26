import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CATALOG } from './catalog.ts';
import { EXERCISES } from './referee/exercises/index.ts';
import { isBetaMatchExercise, isFrontViewSet, isMatchExercise, MATCH_CAMERA_EXERCISES, matchExercises, matchFlags, matchSpot, refereePath } from './match.ts';
import { REFEREE_VERSION } from './referee/replay.ts';

const ALLOWED = ['pushup', 'squat', 'pullup', 'plank'];

test('allow-list: exactly the 4 match exercises; everything else rejected', () => {
  assert.deepEqual([...MATCH_CAMERA_EXERCISES], ALLOWED);
  for (const id of ALLOWED) assert.equal(isMatchExercise(id), true, id);
  for (const id of ['diamond_pushup', 'reverse_lunge', 'knee_pushup', 'dip', 'push_up', 'pull_up', 'PUSHUP', ' pushup', '', null, undefined, 3]) {
    assert.equal(isMatchExercise(id), false, String(id));
  }
  // Every other exercise the referee knows is not allowed.
  for (const id of Object.keys(EXERCISES)) assert.equal(isMatchExercise(id), ALLOWED.includes(id), id);
});

test('picker list: the 4, in order, each a real referee exercise with a database row', () => {
  const list = matchExercises();
  assert.deepEqual(list.map((e) => e.id), ALLOWED);
  for (const e of list) {
    assert.ok(e.name.length > 0);
    assert.ok(CATALOG.some((c) => c.id === e.id && c.dbId === e.id), `${e.id}: catalog row with a dbId`);
  }
});

test('pull-up is the beta match exercise', () => {
  assert.deepEqual(ALLOWED.filter(isBetaMatchExercise), ['pullup']);
});

test('match flags: referee version always, approximate only when skipped', () => {
  const base = { out_of_frame: 1, low_confidence: 0, pose_jump: 0, identical_timing: false };
  assert.deepEqual(matchFlags(base, false), { ...base, referee: REFEREE_VERSION });
  assert.deepEqual(matchFlags(base, true), { ...base, referee: REFEREE_VERSION, approximate: true });
  assert.ok(REFEREE_VERSION.length <= 40, 'fits check_flags (40 chars)');
});

// Source check (no React renderer in this test runner): both battle pickers must build their list from
// matchExercises(), never from referee.EXERCISES.
test('mobile and web battle pickers use matchExercises()', () => {
  for (const f of ['../../apps/mobile/src/app/battle.tsx', '../../apps/web/components/Challenge.tsx']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(src, /const EXERCISES = matchExercises\(\);/, f);
    assert.doesNotMatch(src, /referee\.EXERCISES/, f);
  }
});

test('refereePath for every match exercise (async and live)', () => {
  for (const id of ALLOWED) {
    assert.equal(refereePath({ id: 'b-1', exercise_id: id, duration_s: 60, mode: 'async' }), `/referee/${id}?battle=b-1&seconds=60`);
    assert.equal(refereePath({ id: 'b-1', exercise_id: id, duration_s: 30, mode: 'live' }), `/referee/${id}?battle=b-1&seconds=30&live=1`);
  }
});

test('match camera check: a phone spot for every match exercise; pull-up uses the PR #35 card and is Beta', () => {
  for (const id of ALLOWED) {
    const s = matchSpot(id);
    assert.ok(s.title.length > 0 && s.lines.length > 0 && s.lines.every((l) => l.length > 10), id);
    assert.equal(s.beta, id === 'pullup', id);
  }
  assert.equal(matchSpot('pullup').title, 'Best phone spot for pull-ups');
});

test('counted from the front: only push-ups vs a BOT, never a ranked or live match', () => {
  assert.equal(isFrontViewSet({ bot: true, exerciseId: 'pushup' }), true);
  assert.equal(isFrontViewSet({ bot: false, exerciseId: 'pushup' }), false);
  for (const id of ['squat', 'pullup', 'plank']) assert.equal(isFrontViewSet({ bot: true, exerciseId: id }), false);
});
