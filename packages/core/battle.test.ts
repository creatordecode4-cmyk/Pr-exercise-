import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleState, stateText, timeLeft, type BattleRow } from './battle.ts';

const A = 'a', B = 'b';
const now = Date.parse('2026-12-10T12:00:00Z');
const row = (o: Partial<BattleRow>): BattleRow => ({
  id: 'x', challenger_id: A, opponent_id: B, exercise_id: 'squat', duration_s: 60, status: 'pending',
  created_at: '2026-12-10T10:00:00Z', expires_at: '2026-12-12T10:00:00Z', winner_id: null, review: [], ...o,
});

test('battle: whose turn it is, from each side', () => {
  assert.equal(battleState(row({ status: 'pending' }), A, now), 'your_turn');
  assert.equal(battleState(row({ status: 'pending' }), B, now), 'waiting');
  assert.equal(battleState(row({ status: 'waiting' }), B, now), 'incoming');
  assert.equal(battleState(row({ status: 'waiting' }), A, now), 'waiting');
  assert.equal(battleState(row({ status: 'accepted' }), B, now), 'your_turn');
});

test('battle: the result comes from the server row (winner_id), never from scores', () => {
  assert.equal(battleState(row({ status: 'done', winner_id: A }), A, now), 'won');
  assert.equal(battleState(row({ status: 'done', winner_id: A }), B, now), 'lost');
  assert.equal(battleState(row({ status: 'done', winner_id: null }), B, now), 'draw');
  assert.equal(battleState(row({ status: 'flagged', winner_id: A }), A, now), 'review', 'flagged: no "won" until cleared');
});

test('battle: open challenges expire after 48 h; finished ones never do', () => {
  const late = Date.parse('2026-12-12T10:00:00Z');
  assert.equal(battleState(row({ status: 'waiting' }), B, late - 1), 'incoming');
  assert.equal(battleState(row({ status: 'waiting' }), B, late), 'expired');
  assert.equal(battleState(row({ status: 'done', winner_id: A }), A, late + 1e9), 'won');
  assert.equal(timeLeft(row({}), now), '46 h left');
  assert.equal(timeLeft(row({}), late - 30 * 60_000), '30 min left');
  assert.equal(timeLeft(row({}), late), null);
  assert.equal(stateText('incoming', 'Aman'), 'Aman challenged you');
});
