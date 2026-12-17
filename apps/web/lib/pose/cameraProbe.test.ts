import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probeText, widened, zoomPlan, type ProbeReport } from './cameraProbe.ts';

test('zoom plan: only a minimum under 1 that is not already set', () => {
  assert.equal(zoomPlan(null, null), null);
  assert.equal(zoomPlan({ min: 1, max: 8 }, 1), null);
  assert.equal(zoomPlan({ min: 0.5, max: 8 }, 1), 0.5);
  assert.equal(zoomPlan({ min: 0.5, max: 8 }, 0.5), null);
});

test('wider view: the body got smaller in the picture', () => {
  assert.equal(widened(0.4, 0.25), 'yes');
  assert.equal(widened(0.4, 0.39), 'no');
  assert.equal(widened(null, 0.3), 'unknown');
});

test('report text: short camera ids, no errors line when none', () => {
  const r: ProbeReport = { zoom: { min: 0.5, max: 8 }, zoomBefore: 1, zoomAfter: 0.5, widened: 'yes', torsoBefore: 0.4, torsoAfter: 0.25,
    cameras: [{ id: 'abcd1234', label: 'Back Ultra Wide' }], width: 1280, height: 960, askedFourThree: true, facing: 'environment', errors: [] };
  const t = probeText(r);
  assert.match(t, /zoom range: 0.5 to 8/);
  assert.match(t, /view wider: yes/);
  assert.match(t, /1280x960 \(1.333\), asked for 4:3/);
  assert.doesNotMatch(t, /errors/);
});
