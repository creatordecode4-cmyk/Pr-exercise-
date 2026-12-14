import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelOf, nearSide, partQuality, qualityMessage, withoutLowerBody } from './quality.ts';

const conf = (fill: number, set: Record<number, number> = {}) => Array.from({ length: 33 }, (_, i) => set[i] ?? fill);

test('quality: levels are green / amber / red', () => {
  assert.equal(levelOf(0.9), 'good');
  assert.equal(levelOf(0.6), 'warn');
  assert.equal(levelOf(0.2), 'bad');
});

test('quality: seven parts, each from its better side', () => {
  const q = partQuality(conf(0.1, { 13: 0.9 })); // left elbow seen
  assert.deepEqual(q.map((p) => p.id), ['head', 'shoulders', 'elbows', 'wrists', 'hips', 'knees', 'ankles']);
  assert.equal(q.find((p) => p.id === 'elbows')!.level, 'good');
  assert.equal(q.find((p) => p.id === 'wrists')!.level, 'bad');
});

test('quality: all seen -> no message', () => {
  assert.equal(qualityMessage(conf(0.9)), null);
});

test('quality: names the near side joint with a plain fix', () => {
  const c = conf(0.9);
  for (const i of [12, 14, 16, 24, 26, 28]) c[i] = 0.1; // right side hidden: left is near
  c[13] = 0.2; // left elbow lost too
  assert.equal(nearSide(c), 'left');
  assert.equal(qualityMessage(c), 'Left elbow not visible: turn slightly or add light');
});

test('quality: feet out of the picture says to move the phone back', () => {
  assert.match(qualityMessage(conf(0.9, { 27: 0.1, 28: 0.1 }))!, /ankle not visible: move the phone back/);
});

test('quality: nobody seen', () => {
  assert.equal(qualityMessage(conf(0)), 'Nobody found: step into the picture, head to feet');
});

test('quality: the message can be limited to the parts the rep needs (front view: hidden feet are fine)', () => {
  const c = Array.from({ length: 33 }, (_, i) => (i >= 25 ? 0.1 : 0.9));
  assert.match(qualityMessage(c) ?? '', /not visible/);
  assert.equal(qualityMessage(c, ['shoulders', 'elbows', 'wrists']), null);
});

test('quality: upper-body view never shows invented hips, knees or ankles as seen', () => {
  const parts = withoutLowerBody(partQuality(conf(0.9)));
  for (const id of ['hips', 'knees', 'ankles']) assert.equal(parts.find((p) => p.id === id)!.level, 'bad', id);
  for (const id of ['head', 'shoulders', 'elbows', 'wrists']) assert.equal(parts.find((p) => p.id === id)!.level, 'good', id);
});
