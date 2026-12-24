import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FPS_GAP_MS, NEW_FPS_METER, NOT_SLOW, SLOW_FOR_MS, SLOW_FPS, fpsStats, slowCause, stepFps, stepSlow, type FpsMeter } from '../fps.ts';

/** Frames at `fps` from `from` for `ms`. */
const feed = (m: FpsMeter, fps: number, from: number, ms: number) => {
  for (let t = from; t < from + ms; t += 1000 / fps) m = stepFps(m, Math.round(t));
  return m;
};

test('fps: average and lowest one-second window', () => {
  assert.deepEqual(fpsStats(NEW_FPS_METER), { avg: null, min: null });
  let m = feed(NEW_FPS_METER, 30, 0, 3000);
  m = feed(m, 20, 3000, 3000);
  const s = fpsStats(m);
  assert.ok(s.avg! > 23 && s.avg! < 27, String(s.avg));
  assert.ok(s.min! >= 19 && s.min! <= 21, String(s.min));
});

test('slow: the reason decides; nobody in the picture or a resting model is never a slow phone', () => {
  assert.equal(SLOW_FPS, 15);
  assert.equal(slowCause({ fps: 5, limitedBy: 'idle' }), null, 'nobody there: the library idles at 12, then 5');
  assert.equal(slowCause({ fps: 0, limitedBy: 'paused' }), null);
  assert.equal(slowCause({ fps: 0, limitedBy: 'device' }), null, 'not measured yet');
  assert.equal(slowCause({ fps: 14, limitedBy: 'target' }), null, 'setup asks for 15');
  assert.equal(slowCause({ fps: 9, limitedBy: 'target' }), 'slow');
  assert.equal(slowCause({ fps: 30, limitedBy: 'camera' }), null);
  assert.equal(slowCause({ fps: 12, limitedBy: 'camera' }), 'slow');
  assert.equal(slowCause({ fps: 11, limitedBy: 'device' }), 'slow');
  assert.equal(slowCause({ fps: 12, limitedBy: 'lowPower' }), 'saver');
  assert.equal(slowCause({ fps: 20, limitedBy: 'thermal' }), null);
  assert.equal(slowCause({ fps: 0, limitedBy: 'thermal' }), 'hot', 'stopped by the heat');
});

test('slow: told after 3 s without a break; a good reading clears it', () => {
  assert.equal(SLOW_FOR_MS, 3000);
  const slow = { fps: 10, limitedBy: 'device' } as const;
  let s = stepSlow(NOT_SLOW, slow, 1000);
  s = stepSlow(s, slow, 3900);
  assert.equal(s.shown, null);
  s = stepSlow(s, { fps: 10, limitedBy: 'thermal' }, 4000);
  assert.equal(s.shown, 'hot', 'the cause may change, the run goes on');
  s = stepSlow(s, { fps: 28, limitedBy: 'camera' }, 4200);
  assert.deepEqual(s, NOT_SLOW);
  assert.equal(stepSlow(stepSlow(s, slow, 5000), null, 9000).shown, null, 'no reading: say nothing');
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
  assert.ok(s.avg! > 29 && s.avg! < 31, String(s.avg));
  assert.ok(s.min! > 28, String(s.min));
  assert.ok(FPS_GAP_MS <= 1000);
});
