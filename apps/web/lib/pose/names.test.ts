import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BLAZEPOSE_NAMES, cameraError, flatten } from './names.ts';

test('BlazePose order: 33 landmarks, key joints at their model indexes', () => {
  assert.equal(BLAZEPOSE_NAMES.length, 33);
  assert.equal(BLAZEPOSE_NAMES[11], 'leftShoulder');
  assert.equal(BLAZEPOSE_NAMES[16], 'rightWrist');
  assert.equal(BLAZEPOSE_NAMES[23], 'leftHip');
  assert.equal(BLAZEPOSE_NAMES[32], 'rightFootIndex');
});

test('flatten: x, y, z, visibility per landmark; missing visibility = 0 (treated as not seen)', () => {
  assert.deepEqual(flatten([{ x: 0.1, y: 0.2, z: 0.3, visibility: 0.9 }, { x: 0.4, y: 0.5, z: 0.6 }]), [0.1, 0.2, 0.3, 0.9, 0.4, 0.5, 0.6, 0]);
});

test('cameraError: plain sentence for each failure', () => {
  assert.match(cameraError(null, false), /https/);
  assert.match(cameraError({ name: 'NotAllowedError' }, true), /blocked/);
  assert.match(cameraError({ name: 'NotFoundError' }, true), /No front camera/);
  assert.match(cameraError({ name: 'NotReadableError' }, true), /busy/);
  assert.match(cameraError({ name: 'NoMediaDevices' }, true), /browser/);
  assert.match(cameraError(new Error('x'), true), /did not start/);
});
