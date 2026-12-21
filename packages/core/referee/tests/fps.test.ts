import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FPS_GAP_MS, NEW_FPS_METER, SLOW_FOR_MS, SLOW_FPS, fpsStats, stepFps, type FpsMeter } from '../fps.ts';

/** Frames at `fps` from `from` for `ms`. */
const feed = (m: FpsMeter, fps: number, from: number, ms: number) => {
  for (let t = from; t < from + ms; t += 1000 / fps) m = stepFps(m, Math.round(t));
  return m;
};

test('fps: average and lowest one-second window', () => {
  assert.deepEqual(fpsStats(NEW_FPS_METER), { avg: null, min: null, slow: false });
  let m = feed(NEW_FPS_METER, 30, 0, 3000);
  m = feed(m, 20, 3000, 3000);
  const s = fpsStats(m);
  assert.ok(s.avg! > 23 && s.avg! < 27, String(s.avg));
  assert.ok(s.min! >= 19 && s.min! <= 21, String(s.min));
  assert.equal(s.slow, false);
});

test('slow: under 15 fps for 3 s shows the chip; a short dip does not; fast again clears it', () => {
  assert.equal(SLOW_FPS, 15);
  assert.equal(SLOW_FOR_MS, 3000);
  let m = feed(NEW_FPS_METER, 30, 0, 2000);
  m = feed(m, 10, 2000, 2000); // 2 s slow: not yet
  assert.equal(m.slow, false);
  m = feed(m, 30, 4000, 2000);
  m = feed(m, 10, 6000, 2600);
  assert.equal(m.slow, false, 'the run restarted after the fast part');
  m = feed(m, 10, 8600, 1000);
  assert.equal(m.slow, true);
  m = feed(m, 30, 9600, 1200);
  assert.equal(m.slow, false);
  assert.ok(fpsStats(m).min! <= 10.5);
});

test('fps: times going backwards start a fresh meter; non-numbers are ignored', () => {
  let m = feed(NEW_FPS_METER, 30, 5000, 2000);
  m = stepFps(m, Number.NaN);
  assert.equal(m.frames > 1, true);
  m = stepFps(m, 10);
  assert.equal(m.frames, 1);
  assert.equal(m.first, 10);
});

test('a pause (no results for over FPS_GAP_MS) is not a slow phone and does not lower the average or the minimum', () => {
  let m = feed(NEW_FPS_METER, 30, 0, 3000);
  m = feed(m, 30, 8000, 3000); // 5 s paused in between
  const s = fpsStats(m);
  assert.equal(s.slow, false);
  assert.ok(s.avg! > 29 && s.avg! < 31, String(s.avg));
  assert.ok(s.min! > 28, String(s.min));
  assert.ok(FPS_GAP_MS <= 1000);
});
