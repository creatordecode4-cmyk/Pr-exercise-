import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA_ATTEMPTS, cameraReport, keepLast, retryCamera } from './cameraRecovery.ts';

test('the first start falls back to CPU at 360p, once', () => {
  assert.deepEqual(CAMERA_ATTEMPTS[1], { delegate: 'cpu', analysisResolution: '360p' });
  assert.equal(retryCamera(0, 'DETECTOR_INIT_FAILED'), true);
  assert.equal(retryCamera(0, 'CAMERA_START_FAILED'), true);
  assert.equal(retryCamera(1, 'DETECTOR_INIT_FAILED'), false, 'only one automatic retry');
});

test('errors another start cannot fix are shown at once', () => {
  for (const code of ['PERMISSION_DENIED', 'MODEL_NOT_FOUND', 'INVALID_CONFIG'])
    assert.equal(retryCamera(0, code), false, code);
});

test('the report keeps every message whole, with the settings each try used', () => {
  const long = 'com.google.mediapipe.framework.Graph' + ' x'.repeat(300);
  const text = cameraReport({
    device: 'Android 14, Pixel 7, app 1.0.0',
    failures: [
      { attempt: 0, code: 'DETECTOR_INIT_FAILED', message: long },
      { attempt: 1, code: 'DETECTOR_INIT_FAILED', message: '' },
    ],
    logs: ['warn detector: the CPU landmarker could not start: boom'],
  });
  assert.ok(text.includes(long), 'not cut');
  assert.match(text, /Try 1 \(delegate auto, analysis auto\): DETECTOR_INIT_FAILED/);
  assert.match(text, /Try 2 \(delegate cpu, analysis 360p\)/);
  assert.match(text, /\(no message\)/);
  assert.match(text, /Log:\nwarn detector: the CPU landmarker could not start: boom$/);
});

test('keepLast keeps the newest items only', () => {
  assert.deepEqual(keepLast([1, 2, 3], [4, 5], 3), [3, 4, 5]);
  assert.deepEqual(keepLast([], [1], 3), [1]);
});
