import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameTime, splitGhost } from './overlayFrame.ts';

test('frame time: the capture time when sane, else the clock', () => {
  assert.equal(frameTime({ captureTime: 990 }, 1000), 990);
  assert.equal(frameTime(undefined, 1000), 1000);
  assert.equal(frameTime({}, 1000), 1000);
  assert.equal(frameTime({ captureTime: 1200 }, 1000), 1000, 'future');
  assert.equal(frameTime({ captureTime: -5000 }, 1000), 1000, 'too old');
  assert.equal(frameTime({ captureTime: Number.NaN }, 1000), 1000);
});

test('ghosts: unsure joints the view may draw, never pure guesses or hidden parts', () => {
  const overlay = { t: 0, j: { left_shoulder: [0.1, 0.2, 0, 0.9], left_elbow: [0.1, 0.4, 0, 0.35], left_knee: [0.1, 0.8, 0, 0.3], nose: [0.1, 0.1, 0, 0.1] } } as never;
  const solid = { t: 0, j: { left_shoulder: [0.1, 0.2, 0, 0.9] } } as never;
  const { pts, ghost } = splitGhost(overlay, solid, new Set(['left_shoulder', 'left_elbow', 'nose']) as never);
  assert.deepEqual([...pts.keys()].sort(), ['left_elbow', 'left_shoulder']);
  assert.deepEqual([...ghost], ['left_elbow']);
});
