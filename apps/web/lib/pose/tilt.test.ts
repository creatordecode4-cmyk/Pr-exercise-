import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameraPitch, tiltWithoutAsking } from './tilt.ts';

test('camera pitch from the phone tilt: front camera, phone leaning back = looking up', () => {
  assert.equal(cameraPitch(90, 0, 'user'), 0);
  assert.equal(cameraPitch(60, 0, 'user'), 30);
  assert.equal(cameraPitch(60, 0, 'environment'), -30);
  assert.equal(cameraPitch(120, 0, 'environment'), 30);
});

test('camera pitch: no reading, or the phone held sideways = null (never a wrong number)', () => {
  assert.equal(cameraPitch(null, 0, 'user'), null);
  assert.equal(cameraPitch(undefined, 0, 'user'), null);
  assert.equal(cameraPitch(Number.NaN, 0, 'user'), null);
  assert.equal(cameraPitch(60, 90, 'user'), null);
  assert.equal(cameraPitch(60, 270, 'user'), null);
  assert.equal(cameraPitch(60, -90, 'user'), null);
});

test('tilt sensor is only used when no permission prompt is needed', () => {
  assert.equal(tiltWithoutAsking({}), false);
  assert.equal(tiltWithoutAsking({ DeviceOrientationEvent: function () {} }), true);
  const ios = Object.assign(function () {}, { requestPermission: () => Promise.resolve('granted') });
  assert.equal(tiltWithoutAsking({ DeviceOrientationEvent: ios }), false);
});
