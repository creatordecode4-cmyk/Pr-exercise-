// Mocked model replies only. These tests never call the real API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFood, checkImage, friendlyError, MAX_IMAGE_BYTES, validateScan, type ModelReply } from './food.ts';

const dal = { name: 'Dal tadka', grams: 150, kcal: 180, protein_g: 9, carbs_g: 22, fat_g: 6, confidence: 0.7 };
const roti = { name: 'Roti x2', grams: 76, kcal: 220, protein_g: 7, carbs_g: 44, fat_g: 2, confidence: 0.8 };
const good = JSON.stringify({ items: [dal, roti] });

test('validateScan accepts good JSON and rounds', () => {
  const v = validateScan(JSON.stringify({ items: [{ ...dal, kcal: 180.04, confidence: 0.712 }] }));
  assert.ok(v.ok);
  assert.equal(v.items[0].kcal, 180);
  assert.equal(v.items[0].confidence, 0.71);
});

test('validateScan accepts an empty plate', () => {
  assert.deepEqual(validateScan('{"items":[]}'), { ok: true, items: [] });
});

test('validateScan rejects bad shapes and values', () => {
  const bad: unknown[] = [
    'not json',
    '[]',
    '{"food":[]}',
    { items: [{ ...dal, kcal: -5 }] },
    { items: [{ ...dal, kcal: '180' }] },
    { items: [{ ...dal, grams: Number.NaN }] },
    { items: [{ ...dal, confidence: 1.4 }] },
    { items: [{ ...dal, name: '   ' }] },
    { items: [{ ...dal, name: 'x'.repeat(81) }] },
    { items: [{ ...dal, protein_g: undefined }] },
    { items: [{ ...dal, kcal: 10, fat_g: 40 }] }, // 360 kcal of fat in a 10 kcal item
    { items: Array(16).fill(dal) },
    null,
  ];
  for (const b of bad) assert.equal(validateScan(b).ok, false, JSON.stringify(b));
});

const replies = (...r: (ModelReply | Error)[]) => {
  let i = 0;
  const calls = { n: 0 };
  const fn = async () => {
    calls.n++;
    const x = r[i++];
    if (x instanceof Error) throw x;
    return x;
  };
  return { fn, calls };
};

test('analyzeFood: valid on first try', async () => {
  const m = replies({ stop: 'end_turn', text: good });
  const out = await analyzeFood(m.fn);
  assert.ok(out.ok);
  assert.equal(out.items.length, 2);
  assert.equal(m.calls.n, 1);
});

test('analyzeFood: invalid, then valid on the one retry', async () => {
  const m = replies({ stop: 'end_turn', text: '{"items":[{"name":"Dal"}]}' }, { stop: 'end_turn', text: good });
  const out = await analyzeFood(m.fn);
  assert.ok(out.ok);
  assert.equal(out.attempts, 2);
});

test('analyzeFood: invalid twice gives up after exactly one retry', async () => {
  const m = replies({ stop: 'end_turn', text: 'oops' }, { stop: 'max_tokens', text: '{"items":[' }, { stop: 'end_turn', text: good });
  const out = await analyzeFood(m.fn);
  assert.equal(out.ok, false);
  assert.equal(m.calls.n, 2);
  assert.ok(!out.ok && out.reason === 'invalid');
});

test('analyzeFood: a failed API call falls back cleanly (no throw, no retry storm)', async () => {
  const m = replies(new Error('529 overloaded'));
  const out = await analyzeFood(m.fn);
  assert.deepEqual(out, { ok: false, reason: 'api_error', attempts: 1, detail: '529 overloaded' });
  assert.equal(m.calls.n, 1);
  assert.match(friendlyError(out.ok ? '' : out.reason), /by hand/);
});

test('analyzeFood: refusal is not retried', async () => {
  const m = replies({ stop: 'refusal', text: '' }, { stop: 'end_turn', text: good });
  const out = await analyzeFood(m.fn);
  assert.ok(!out.ok && out.reason === 'refused');
  assert.equal(m.calls.n, 1);
});

test('checkImage: type, size and magic bytes', () => {
  const jpeg = new Uint8Array(100); jpeg.set([0xff, 0xd8, 0xff]);
  const png = new Uint8Array(100); png.set([0x89, 0x50, 0x4e, 0x47]);
  assert.equal(checkImage(jpeg, 'image/jpeg'), null);
  assert.equal(checkImage(png, 'image/png'), null);
  assert.match(checkImage(png, 'image/jpeg')!, /claims/);
  assert.match(checkImage(jpeg, 'image/gif')!, /unsupported/);
  assert.match(checkImage(jpeg, undefined)!, /unsupported/);
  const big = new Uint8Array(MAX_IMAGE_BYTES + 1); big.set([0xff, 0xd8, 0xff]);
  assert.match(checkImage(big, 'image/jpeg')!, /too large/);
  assert.match(checkImage(new Uint8Array(3), 'image/jpeg')!, /too small/);
});
