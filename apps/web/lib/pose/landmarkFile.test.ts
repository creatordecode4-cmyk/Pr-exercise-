import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLandmarkRecorder, landmarkFile, landmarkFileName } from './landmarkFile.ts';

test('landmark file: frames with picture and world points, rounded, times from the first frame, no video', () => {
  const frames = [
    { t: 1000, j: { nose: [0.123456, 0.5, 0, 0.98765] as [number, number, number, number] }, w: { nose: [0.1, -0.523456, 0.2] as [number, number, number] } },
    { t: 1033.4, j: {} },
  ];
  const out = JSON.parse(landmarkFile(frames, { exercise: 'pushup', aspect: 0.5625, savedAt: new Date('2026-12-14T10:00:00Z') }));
  assert.equal(out.exercise, 'pushup');
  assert.deepEqual(out.frames[0], { t: 0, j: { nose: [0.1235, 0.5, 0, 0.9877] }, w: { nose: [0.1, -0.5235, 0.2] } });
  assert.deepEqual(out.frames[1], { t: 33, j: {} });
  assert.match(out.note, /no video/);
  assert.ok(!/image|video":|data:/.test(JSON.stringify(out.frames)));
});

test('landmark recorder: capped, oldest frames dropped first', () => {
  const r = createLandmarkRecorder(3);
  for (let t = 0; t < 5; t++) r.push({ t, j: {} });
  assert.equal(r.size, 3);
  assert.equal(r.dropped, 2);
  assert.deepEqual(r.frames().map((f) => f.t), [2, 3, 4]);
  r.clear();
  assert.equal(r.size, 0);
});

test('landmark file name: safe characters only', () => {
  assert.equal(landmarkFileName('pushup', new Date('2026-12-14T10:00:00.000Z')), 'pr-landmarks-pushup-2026-12-14T10-00-00-000Z.json');
});
