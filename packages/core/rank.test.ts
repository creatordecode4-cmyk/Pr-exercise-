import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rankFromXp, repXp, sessionXp, overallRank, battleXp, expectedWin,
  BATTLE_WIN_XP, BATTLE_LOSS_XP, BATTLE_MAX_SWING, STEP_START,
} from './rank.ts';

test('18 steps: 6 tiers x 3 divisions, strictly increasing', () => {
  assert.equal(STEP_START.length, 18);
  for (let i = 1; i < STEP_START.length; i++) assert.ok(STEP_START[i] > STEP_START[i - 1]);
});

test('rankFromXp boundaries', () => {
  assert.equal(rankFromXp(0).label, 'Bronze III');
  assert.equal(rankFromXp(249).label, 'Bronze III');
  assert.equal(rankFromXp(250).label, 'Bronze II');
  const gold = rankFromXp(2480);
  assert.equal(gold.label, 'Gold II');
  assert.equal(gold.floor, 2400);
  assert.equal(gold.next, 3000);
  assert.equal(rankFromXp(3000).label, 'Gold I');
  const top = rankFromXp(10_000_000);
  assert.equal(top.label, 'Legend I');
  assert.equal(top.step, 17);
  assert.equal(top.next, null);
});

test('rankFromXp treats bad input as 0 XP', () => {
  for (const bad of [-5, NaN, -Infinity]) assert.equal(rankFromXp(bad).label, 'Bronze III');
  assert.equal(rankFromXp(Infinity).label, 'Bronze III'); // not finite, so not trusted
});

test('repXp: flagged = 0, valid scales by clamped form', () => {
  assert.equal(repXp({ valid: false, formScore: 1 }), 0);
  assert.equal(repXp({ valid: true, formScore: 1 }), 10);
  assert.equal(repXp({ valid: true, formScore: 0.5 }), 5);
  assert.equal(repXp({ valid: true, formScore: 1.7 }), 10);
  assert.equal(repXp({ valid: true, formScore: -1 }), 0);
  assert.equal(repXp({ valid: true, formScore: NaN }), 0);
});

test('sessionXp rounds once at the end', () => {
  // 3 reps at 0.85 = 25.5 -> 26 (per-rep rounding would give 8.5->9 x3 = 27 or 8 x3 = 24)
  const reps = [0.85, 0.85, 0.85].map((f) => ({ valid: true, formScore: f }));
  assert.equal(sessionXp(reps), 26);
  assert.equal(sessionXp([...reps, { valid: false, formScore: 1 }]), 26);
  assert.equal(sessionXp([]), 0);
});

test('overallRank sums per-exercise XP, ignoring bad values', () => {
  assert.equal(overallRank([1000, 1480]).label, 'Gold II');
  assert.equal(overallRank([1000, -50, NaN]).xp, 1000);
  assert.equal(overallRank([]).label, 'Bronze III');
});

test('battleXp: equal ranks give the base 120 / 30', () => {
  assert.deepEqual(battleXp(7, 7), { winner: BATTLE_WIN_XP, loser: BATTLE_LOSS_XP });
  assert.equal(expectedWin(7, 7), 0.5);
});

test('battleXp: upset pays the winner more, favourite win pays less', () => {
  const upset = battleXp(4, 10);
  const favourite = battleXp(10, 4);
  assert.ok(upset.winner > BATTLE_WIN_XP && upset.loser < BATTLE_LOSS_XP);
  assert.ok(favourite.winner < BATTLE_WIN_XP && favourite.loser > BATTLE_LOSS_XP);
});

test('battleXp: adjustment never exceeds the max swing', () => {
  const lo = (b: number) => Math.round(b * (1 - BATTLE_MAX_SWING));
  const hi = (b: number) => Math.round(b * (1 + BATTLE_MAX_SWING));
  for (const [w, l] of [[0, 17], [17, 0], [0, 0], [17, 17]]) {
    const r = battleXp(w, l);
    assert.ok(r.winner >= lo(BATTLE_WIN_XP) && r.winner <= hi(BATTLE_WIN_XP), `winner ${w}v${l}`);
    assert.ok(r.loser >= lo(BATTLE_LOSS_XP) && r.loser <= hi(BATTLE_LOSS_XP), `loser ${w}v${l}`);
  }
});
