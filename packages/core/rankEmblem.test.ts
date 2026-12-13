import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIERS } from './rank.ts';
import { emblemStyle, RANK_EMBLEMS } from './rankEmblem.ts';

test('emblems: exactly the tiers rank.ts has, no Master/Grandmaster/Apex yet', () => {
  assert.deepEqual(Object.keys(RANK_EMBLEMS), [...TIERS]);
});

test('emblems: colours are hex, flame grows and chevrons never drop as you climb', () => {
  let prev = RANK_EMBLEMS[TIERS[0]];
  for (const t of TIERS) {
    const e = RANK_EMBLEMS[t];
    for (const c of [e.c1, e.c2, e.c3]) assert.match(c, /^#[0-9A-F]{6}$/, `${t} ${c}`);
    assert.ok([1, 2, 3].includes(e.chevrons), t);
    if (t !== TIERS[0]) {
      assert.ok(e.flameScale > prev.flameScale, `${t} flame should be bigger than the tier below`);
      assert.ok(e.chevrons >= prev.chevrons, `${t} chevrons`);
    }
    prev = e;
  }
});

test('emblems: unknown tier falls back to Bronze, prototype keys too', () => {
  assert.equal(emblemStyle('Gold'), RANK_EMBLEMS.Gold);
  assert.equal(emblemStyle('Apex'), RANK_EMBLEMS.Bronze);
  assert.equal(emblemStyle('toString'), RANK_EMBLEMS.Bronze);
  assert.equal(emblemStyle(''), RANK_EMBLEMS.Bronze);
});
