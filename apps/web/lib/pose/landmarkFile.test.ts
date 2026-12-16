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

test('landmark file: weak knee cues per rep go in a "cues" array (empty when none)', () => {
  const at = new Date('2026-12-14T10:00:00Z');
  assert.deepEqual(JSON.parse(landmarkFile([], { exercise: 'pushup', aspect: 1, savedAt: at })).cues, []);
  const cue = { rep: 1, view: 'upper' as const, noseShoulderTop: 0.4, noseShoulderBottom: 0.3, shoulderGrowth: 0.08, headWristTop: 1.2, headWristBottom: 0.5 };
  assert.deepEqual(JSON.parse(landmarkFile([], { exercise: 'pushup', aspect: 1, savedAt: at, cues: [cue] })).cues, [cue]);
});

test('landmark file: pull-up / dip cues and the counter trace are saved; no trace key for other exercises', () => {
  const at = new Date('2026-12-14T10:00:00Z');
  const cue = { rep: 1, kind: 'pullup' as const, view: 'front' as const, peak: 1.1, dispMax: 0.95, armMax: 1.2, elbowMin: null, elbowEnd: null, swing: 0.1, axis: 2.5, unit: 0.12, ms: 1500 };
  // The any-angle fields: baseline, dominant axis, displacement against the threshold, per frame.
  const row = {
    t: 1200, state: 'MOVING' as const, phase: 'goingDown' as const, gate: true, progress: 0.5, full: false, lockout: null,
    disp: 0.4, top: 0.8, arm: 0.6, nose: 0.3, elbow: null, base: [0.5, 0.3] as [number, number], axis: 2.5, unit: 0.12, view: 'front' as const, event: 'attempt starts',
    sess: 'COUNTING' as const, rest: 0.02, e: 0.48, peak: 0.5, rref: 1.14, countAt: 0.455, commitAt: 0.25, L: 0.21, why: null,
  };
  const out = JSON.parse(landmarkFile([], { exercise: 'pullup', aspect: 1, savedAt: at, cues: [cue], trace: [row] }));
  assert.deepEqual(out.cues, [cue]);
  assert.deepEqual(out.trace, [row]);
  assert.equal('trace' in JSON.parse(landmarkFile([], { exercise: 'squat', aspect: 1, savedAt: at, trace: null })), false);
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
