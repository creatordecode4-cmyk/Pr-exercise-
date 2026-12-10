import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, decidePush, inQuietHours, localTime, pushText, type PushPrefs } from './notifications.ts';

const at = (iso: string) => new Date(iso);
const ist: PushPrefs = { ...DEFAULT_PREFS, tz: 'Asia/Kolkata' }; // quiet 22:00-08:00 IST

test('quiet hours wrap midnight; equal start/end means none', () => {
  assert.ok(inQuietHours(23, 22, 8) && inQuietHours(0, 22, 8) && inQuietHours(7, 22, 8));
  assert.ok(!inQuietHours(8, 22, 8) && !inQuietHours(21, 22, 8));
  assert.ok(inQuietHours(13, 13, 15) && !inQuietHours(15, 13, 15));
  assert.ok(!inQuietHours(3, 0, 0));
});

test('local time follows the time zone; bad zone falls back to UTC', () => {
  assert.deepEqual(localTime(at('2026-12-10T18:00:00Z'), 'Asia/Kolkata'), { h: 23, m: 30 });
  assert.deepEqual(localTime(at('2026-12-10T18:00:00Z'), 'Not/AZone'), { h: 18, m: 0 });
});

test('daytime: send. type off: drop. older than a day: drop', () => {
  const noon = at('2026-12-10T06:30:00Z'); // 12:00 IST
  assert.deepEqual(decidePush(ist, 'result_ready', {}, noon, noon), { send: true });
  assert.deepEqual(decidePush({ ...ist, result_ready: false }, 'result_ready', {}, noon, noon), { send: false, drop: true });
  assert.deepEqual(decidePush(ist, 'result_ready', {}, at('2026-12-09T05:00:00Z'), noon), { send: false, drop: true });
  const tenUtc = at('2026-12-10T10:00:00Z');
  assert.deepEqual(decidePush(null, 'weekly_summary', {}, tenUtc, tenUtc), { send: true }, 'no settings row = defaults (UTC)');
});

test('quiet hours: retry when they end; live invite dropped (it expires)', () => {
  const late = at('2026-12-10T18:00:00Z'); // 23:30 IST, quiet until 08:00 IST = 02:30Z
  const d = decidePush(ist, 'challenge_accepted', {}, late, late);
  assert.ok(!d.send && !d.drop);
  assert.equal(d.retryAt.toISOString(), '2026-12-11T02:30:00.000Z');
  assert.deepEqual(decidePush(ist, 'challenge_received', { live: true }, late, late), { send: false, drop: true });
});

test('push text names the exercise, never a person', () => {
  assert.match(pushText('challenge_received', { exercise: 'Push-up', live: true }).body, /live Push-up battle/);
  assert.equal(pushText('weekly_summary', { sets: 1, reps: 12 }).body, '1 set, 12 clean reps. Nice work.');
  assert.match(pushText('weekly_summary', { sets: 0 }).body, /No pressure/);
});
