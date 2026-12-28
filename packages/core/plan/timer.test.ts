import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pauseTimer, resumeTimer, startTimer, timerView, type SetTimer } from './timer.ts';

const T0 = 1_000_000;
const show = (t: SetTimer, ms: number) => { const v = timerView(t, T0 + ms); return v.phase === 'lead' ? v.text : v.phase === 'run' ? v.left : 'done'; };

test('countdown order: 3, 2, 1, Go, then the target time down to the end', () => {
  const t = startTimer(30, T0);
  assert.deepEqual([0, 999, 1000, 2000, 3000, 3999].map((ms) => show(t, ms)), ['3', '3', '2', '1', 'Go', 'Go']);
  assert.deepEqual([4000, 5000, 32_999, 33_000, 33_999].map((ms) => show(t, ms)), [30, 29, 2, 1, 1]);
});

test('finish: done after the full time, not before, and it stays done', () => {
  const t = startTimer(30, T0);
  assert.equal(show(t, 33_999), 1);
  assert.equal(show(t, 34_000), 'done');
  assert.equal(pauseTimer(t, T0 + 34_000), t, 'nothing left to pause');
});

test('pause and resume: the time stands still, also in the countdown and more than once', () => {
  let t = pauseTimer(startTimer(30, T0), T0 + 14_000);
  assert.deepEqual([show(t, 14_000), show(t, 500_000)], [20, 20]);
  assert.equal(pauseTimer(t, T0 + 99_000), t, 'a second Pause changes nothing');
  t = resumeTimer(t, T0 + 100_000);
  assert.deepEqual([show(t, 100_000), show(t, 105_000)], [20, 15]);
  t = resumeTimer(pauseTimer(t, T0 + 105_000), T0 + 200_000);
  assert.deepEqual([show(t, 214_999), show(t, 215_000)], [1, 'done']);
  const lead = resumeTimer(pauseTimer(startTimer(30, T0), T0 + 1500), T0 + 60_000);
  assert.equal(show(lead, 60_000), '2');
  assert.equal(resumeTimer(lead, T0 + 61_000), lead, 'not paused: nothing to resume');
});

test('background or locked screen: right after a gap without any ticks', () => {
  const t = startTimer(60, T0);
  assert.equal(show(t, 44_000), 20);
  assert.equal(show(t, 3_600_000), 'done');
  assert.equal(show(pauseTimer(t, T0 + 10_000), 3_600_000), 54, 'paused before the lock: still paused');
  assert.equal(show(t, -5000), '3', 'the phone clock was set back');
});
