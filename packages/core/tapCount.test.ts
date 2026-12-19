import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MIN_REP_MS } from './referee/engine.ts';
import {
  NO_HOLD, NO_TAPS, TAP_PRACTICE_LABEL, canPlayWithoutCamera, heldSeconds, startHold, stopHold, tapRep,
} from './tapCount.ts';

const END = 60_000;
const taps = (times: number[]) => times.reduce((s, t) => tapRep(s, t, END), NO_TAPS).count;

test('MIN_REP_MS is still 800 (this feature does not change it)', () => {
  assert.equal(MIN_REP_MS, 800);
});

test('each tap is one rep; taps closer than 800 ms to the last counted one are ignored', () => {
  assert.equal(taps([1000]), 1);
  assert.equal(taps([1000, 1799]), 1, '799 ms later: ignored');
  assert.equal(taps([1000, 1800]), 2, 'exactly 800 ms later: counts');
  assert.equal(taps([1000, 1100, 1200, 1300, 1800]), 2, 'spam inside the window is ignored, the window starts at the counted tap');
  assert.equal(taps(Array.from({ length: 100 }, (_, i) => i * 50)), 7, '20 taps a second for 5 s: counted at 0, 0.8, ... 4.8 s only');
});

test('taps before the start or after the match end are ignored', () => {
  assert.equal(taps([-5, 60_001]), 0);
  assert.equal(taps([59_999, 60_000]), 1);
});

test('plank: a timer the player starts and stops, capped at the match end', () => {
  let h = startHold(NO_HOLD, 2000, END);
  assert.equal(heldSeconds(h, 12_500, END), 10, 'running');
  h = stopHold(h, 12_500, END);
  assert.equal(heldSeconds(h, 30_000, END), 10, 'stopped: does not grow');
  h = startHold(h, 30_000, END);
  assert.equal(startHold(h, 31_000, END), h, 'start while running: no change');
  assert.equal(heldSeconds(h, 90_000, END), 40, 'capped at the end: 10 + 30');
  assert.equal(heldSeconds(stopHold(h, 90_000, END), 0, END), 40);
  assert.equal(stopHold(NO_HOLD, 5000, END), NO_HOLD, 'stop without start: no change');
  assert.equal(startHold(NO_HOLD, END, END), NO_HOLD, 'cannot start after the end');
});

test('only a practice match vs the BOT can fall back to tapping, never a battle', () => {
  assert.equal(canPlayWithoutCamera({ bot: { name: 'x' }, battle: null }), true);
  assert.equal(canPlayWithoutCamera({ bot: null, battle: { id: 'b1' } }), false, 'ranked/friend battle');
  assert.equal(canPlayWithoutCamera({ bot: { name: 'x' }, battle: { id: 'b1' } }), false);
  assert.equal(canPlayWithoutCamera({ bot: null, battle: null }), false, 'solo set');
});

test('the label says practice only, tap count, no rank, no XP', () => {
  assert.equal(TAP_PRACTICE_LABEL, 'Practice only - tap count, no rank, no XP');
});

test('tap counting has no network, storage, battle or XP code', () => {
  const src = readFileSync(new URL('./tapCount.ts', import.meta.url), 'utf8');
  const imports = [...src.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['./referee/engine.ts']);
  assert.doesNotMatch(src.replace(/^\/\/.*$/gm, ''), /fetch|supabase|rpc|AsyncStorage|battle_|xp_|award/i);
});
