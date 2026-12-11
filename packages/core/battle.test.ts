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

test('replayAt: counts, form and faults at a moment in time', async () => {
  const { replayAt } = await import('./battle.ts');
  const r = (user_id: string, rep_no: number, at_ms: number | null, valid: boolean, form_score: number, reason: string | null = null) =>
    ({ user_id, rep_no, at_ms, valid, form_score, reason });
  const reps = [
    r('a', 1, 1000, true, 0.9), r('a', 2, 2000, false, 0, 'Not deep enough'), r('a', 3, 3000, true, 0.7, 'Heels lifting'),
    r('a', 4, 4000, false, 0, 'Not deep enough'), r('a', 5, null, true, 1), r('b', 1, 500, true, 0.5),
  ];
  assert.deepEqual(replayAt(reps, 'a', 0), { valid: 0, attempts: 0, formPct: null, faults: [] });
  assert.deepEqual(replayAt(reps, 'a', 2500), { valid: 1, attempts: 2, formPct: 90, faults: ['Not deep enough'] });
  // Newest first, no duplicates; untimed rep 5 never shows; b's reps never leak into a's panel.
  assert.deepEqual(replayAt(reps, 'a', 99_000), { valid: 2, attempts: 4, formPct: 80, faults: ['Not deep enough', 'Heels lifting'] });
  assert.equal(replayAt(reps, 'b', 99_000).valid, 1);
});

test('live battle states', () => {
  const live = (x: Partial<BattleRow>) => row({ mode: 'live', ...x });
  assert.equal(battleState(live({ status: 'pending' }), A, now), 'lobby', 'challenger waits in the lobby');
  assert.equal(battleState(live({ status: 'pending' }), B, now), 'incoming');
  assert.equal(battleState(live({ status: 'accepted' }), A, now), 'lobby');
  assert.equal(battleState(live({ status: 'accepted' }), B, now), 'lobby');
  assert.equal(battleState(live({ status: 'live' }), B, now), 'live');
  assert.equal(battleState(live({ status: 'left', left_id: B }), A, now), 'opponent_left');
  assert.equal(battleState(live({ status: 'left', left_id: B }), B, now), 'you_left');
  assert.equal(stateText('opponent_left', 'Aman'), 'Aman left');
});
