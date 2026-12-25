import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CATALOG } from './catalog.ts';
import { EXERCISES } from './referee/exercises/index.ts';
import { isBetaMatchExercise, isMatchExercise, MATCH_CAMERA_EXERCISES, matchExercises, matchFlags, matchSpot, refereePath } from './match.ts';
import { REFEREE_VERSION } from './referee/replay.ts';

const ALLOWED = ['squat', 'pullup', 'plank'];

test('allow-list: exactly the 3 match exercises; everything else (push-up too) rejected', () => {
  assert.deepEqual([...MATCH_CAMERA_EXERCISES], ALLOWED);
  for (const id of ALLOWED) assert.equal(isMatchExercise(id), true, id);
  for (const id of ['pushup', 'diamond_pushup', 'reverse_lunge', 'knee_pushup', 'dip', 'push_up', 'pull_up', 'PUSHUP', ' pushup', '', null, undefined, 3]) {
    assert.equal(isMatchExercise(id), false, String(id));
  }
  // Every other exercise the referee knows is not allowed.
  for (const id of Object.keys(EXERCISES)) assert.equal(isMatchExercise(id), ALLOWED.includes(id), id);
});

test('picker list: the 3, in order, each a real referee exercise with a database row', () => {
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

test('refereePath for every match exercise, and for old push-up battles (async and live)', () => {
  assert.ok(EXERCISES.pushup, 'the push-up referee is still there for old battles');
  for (const id of [...ALLOWED, 'pushup']) {
    assert.equal(refereePath({ id: 'b-1', exercise_id: id, duration_s: 60, mode: 'async' }), `/referee/${id}?battle=b-1&seconds=60`);
    assert.equal(refereePath({ id: 'b-1', exercise_id: id, duration_s: 30, mode: 'live' }), `/referee/${id}?battle=b-1&seconds=30&live=1`);
  }
});

test('match camera check: a phone spot for every match exercise and old push-up battles; pull-up uses the PR #35 card and is Beta', () => {
  for (const id of [...ALLOWED, 'pushup']) {
    const s = matchSpot(id);
    assert.ok(s.title.length > 0 && s.lines.length > 0 && s.lines.every((l) => l.length > 10), id);
    assert.equal(s.beta, id === 'pullup', id);
  }
  assert.equal(matchSpot('pullup').title, 'Best phone spot for pull-ups');
});
