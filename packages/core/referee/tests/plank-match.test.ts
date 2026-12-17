// Plank in ranked matches, end to end on the client side: a clean hold through the real referee session, then the
// server's battle_sanity / judge_battle rules re-done in JS (a mirror of the SQL, not the SQL itself).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, plank, type RepEvent } from '../index.ts';
import { plankHold } from './fixtures/generate.ts';

function run(seconds: number, sag = 0, seed = 11): RepEvent[] {
  const s = createSession(plank, 9 / 16);
  for (const f of plankHold([{ seconds, sag }], seed)) s.push(f);
  return s.finish().reps;
}

/** battle_sanity's timing numbers (supabase/migrations/20261214000000_battles.sql, battle_sanity). */
function sanity(reps: RepEvent[], duration: number) {
  const valid = reps.filter((r) => r.valid).sort((a, b) => a.rep_no - b.rep_no);
  const gaps = valid.slice(1).map((r, i) => (r.at_ms ?? 0) - (valid[i].at_ms ?? 0));
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const spread = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length) / mean;
  const minGap = Math.min(...gaps);
  return {
    n: valid.length, minGap, spread,
    oldIdentical: gaps.length >= 4 && spread < 0.02,                              // the rule before PR B
    tooFast: valid.length > duration / 0.8 || minGap < 400,                     // unchanged rule
    plankClock: valid.length > duration / 2 + 1 || minGap < 1500,               // PR B plank rule
  };
}

test('plank match: a clean 60 s hold was flagged by the old timing rule, passes the new plank rule', () => {
  const reps = run(60);
  const s = sanity(reps, 60);
  assert.ok(s.n >= 28 && s.n <= 30, `valid reps ${s.n}`);
  assert.ok(reps.every((r) => typeof r.at_ms === 'number'), 'every rep has a time (else "Rep timing missing")');
  assert.equal(s.oldIdentical, true, `old rule: spread ${s.spread.toFixed(4)} < 0.02 -> "Every rep took exactly the same time"`);
  assert.equal(s.tooFast, false);
  assert.equal(s.plankClock, false, `min gap ${s.minGap} ms`);
});

test('plank match: the longer valid hold wins (judge_battle: more valid reps)', () => {
  const longer = run(50).filter((r) => r.valid).length;
  const shorter = run(30, 0, 12).filter((r) => r.valid).length;
  assert.ok(longer > shorter, `${longer} vs ${shorter}`);
  // Sagging time is not valid time: it can't win a match.
  const sagging = run(50, 0.14, 13).filter((r) => r.valid).length;
  assert.ok(sagging < shorter, `sagging ${sagging}`);
});
