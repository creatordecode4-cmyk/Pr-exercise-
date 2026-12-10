import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreFixture, summarize } from './accuracy.ts';

test('score: exact match, a missed rep, an extra rep, a wrong verdict', () => {
  assert.deepEqual(scoreFixture('VVx', [true, true, false]), { expected: 3, counted: 3, countExact: true, verdictHits: 3, verdictTotal: 3 });
  assert.equal(scoreFixture('VVx', [true, true]).verdictHits, 2);
  assert.equal(scoreFixture('VVx', [true, true]).verdictTotal, 3, 'a missed rep counts against');
  assert.equal(scoreFixture('VV', [true, true, true]).verdictTotal, 3, 'an extra rep counts against');
  assert.equal(scoreFixture('Vx', [true, true]).verdictHits, 1);
});

test('summary: grouped by exercise and source, percent rounded', () => {
  const s = (e: string, g: boolean[]) => scoreFixture(e, g);
  const rows = summarize([
    { exercise: 'pushup', synthetic: true, score: s('VVV', [true, true, true]) },
    { exercise: 'pushup', synthetic: true, score: s('VVV', [true, false, true]) },
    { exercise: 'pushup', synthetic: false, score: s('Vx', [true]) },
  ]);
  assert.deepEqual(rows.map((r) => [r.source, r.fixtures, r.exactCounts, r.verdictPct]), [['real', 1, 0, 50], ['synthetic', 2, 2, 83.3]]);
});
