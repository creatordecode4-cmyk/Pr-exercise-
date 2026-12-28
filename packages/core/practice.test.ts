// Train tab helpers: phone-only storage shapes and "Your best" from real saved data (never made-up numbers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addSession, dayDone, draftFor, nextUp, parseSessions, phoneBests, sessionStreak, MAX_PRACTICE_SESSIONS, TRAIN_NOTE,
  PRACTICE_STATE_KEY, PRACTICE_SESSIONS_KEY, PRACTICE_DRAFT_KEY, type PracticeSession,
} from './practice.ts';
import { planDay, setTarget } from './plan/levels.ts';

const s = (at: string, results: PracticeSession['results'], o: Partial<PracticeSession> = {}): PracticeSession =>
  ({ at, level: 'beginner', day: 1, goalMet: true, results, synced: false, ...o });

test('no saved data -> no bests (no mock numbers)', () => {
  assert.deepEqual(phoneBests({}, []), []);
});

test('bests come from camera sets and ticked practice sets, labelled apart', () => {
  const recent = { pushup: [{ valid: 12, holdS: 0 }, { valid: 15, holdS: 0 }, { valid: 9, holdS: 0 }], plank: [{ valid: 2, holdS: 40 }, { valid: 3, holdS: 65 }] };
  const sessions = [
    s('2026-12-01T10:00:00Z', { pushup: [10, 18, null], plank: [30, 45], jumping_jacks_warmup: [500], jumping_jacks: [20] }),
    s('2026-12-03T10:00:00Z', { pushup: [11, 12, 9], wall_sit: [60] }),
  ];
  const b = phoneBests(recent, sessions);
  const by = Object.fromEntries(b.map((r) => [r.key, r]));
  assert.deepEqual({ ...by.pushup }, { key: 'pushup', name: 'Push-up', unit: 'reps', camera: 15, self: 18 });
  assert.equal(by.plank.unit, 'seconds');
  assert.equal(by.plank.camera, 65, 'plank camera best is seconds held, not valid ticks');
  assert.equal(by.plank.self, 45);
  assert.equal(by.wall_sit.camera, null);
  assert.equal(by.wall_sit.self, 60);
  assert.equal(by.jumping_jacks.unit, 'reps', 'older sessions counted jacks in reps');
  assert.ok(!('jumping_jacks_warmup' in by), 'warm-up is not a best');
  assert.deepEqual(b.map((r) => r.name), [...b.map((r) => r.name)].sort((x, y) => x.localeCompare(y)));
});

test('unticked sets (null) and zeros are never a best', () => {
  assert.deepEqual(phoneBests({ squat: [{ valid: 0, holdS: 0 }] }, [s('2026-12-01T10:00:00Z', { squat: [null, 0] })]), []);
});

test('stored sessions: broken entries dropped, never throws', () => {
  const good = s('2026-12-01T10:00:00Z', { pushup: [5, null] });
  const parsed = parseSessions([good, null, 3, { ...good, level: 'god' }, { ...good, day: 4 }, { ...good, at: 'x' },
    { ...good, results: { pushup: ['a'] } }, { ...good, results: { pushup: [-1] } }]);
  assert.equal(parsed.length, 3, JSON.stringify(parsed));
  assert.deepEqual(parsed[0], good);
  assert.deepEqual([parsed[1].results, parsed[2].results], [{}, {}], 'a broken result list is dropped, the session stays');
  assert.deepEqual(parseSessions('nope'), []);
  assert.deepEqual(parseSessions(undefined), []);
});

test('addSession keeps the newest sessions only', () => {
  let list: PracticeSession[] = [];
  for (let i = 0; i < MAX_PRACTICE_SESSIONS + 5; i++) list = addSession(list, { at: new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString(), level: 'beginner', day: 1, goalMet: true, results: {} });
  assert.equal(list.length, MAX_PRACTICE_SESSIONS);
  assert.ok(list[0].at > '2026-01-05');
  assert.equal(list.at(-1)!.synced, false);
});

test('draft is only restored for the same level and day', () => {
  const on = '2026-12-22', d = { date: on, level: 'beginner', day: 2, results: { pushup: [4, null] }, checked: { pushup: [true, false] } };
  assert.deepEqual(draftFor(d, 'beginner', 2, on), d);
  assert.equal(draftFor(d, 'beginner', 1, on), null);
  assert.equal(draftFor(d, 'advanced', 2, on), null);
  assert.equal(draftFor(null, 'beginner', 2, on), null);
  assert.equal(draftFor({ ...d, checked: 'x' }, 'beginner', 2, on), null);
  assert.equal(draftFor(d, 'beginner', 2, '2026-12-29'), null, 'last Tuesday\'s ticks are not this Tuesday\'s');
  assert.equal(draftFor({ ...d, date: undefined }, 'beginner', 2, on), null, 'a draft without a date');
});

test('same storage keys as the web device copy', () => {
  const web = readFileSync(new URL('../../apps/web/lib/plan/store.ts', import.meta.url), 'utf8');
  for (const k of [PRACTICE_STATE_KEY, PRACTICE_SESSIONS_KEY, PRACTICE_DRAFT_KEY]) assert.ok(web.includes(`'${k}'`), k);
});

test('practice is honest: no XP, no rank, no camera; nothing sent', () => {
  assert.match(TRAIN_NOTE, /No camera/);
  assert.match(TRAIN_NOTE, /No XP, no rank/);
  const src = readFileSync(new URL('./practice.ts', import.meta.url), 'utf8');
  assert.ok(!/fetch\(|supabase|\.rpc\(|AsyncStorage|xp_|award/i.test(src.replace(/^\s*\/\/.*$/gm, '')));
});

test('sessionStreak: finished sessions by local day; two in a day = 1, rest days allowed, a long gap ends it', () => {
  const day = (d: number, h = 12) => s(new Date(2026, 11, d, h).toISOString(), {}, { goalMet: false });
  const now = new Date(2026, 11, 17, 9);
  assert.equal(sessionStreak([], now), 0);
  assert.equal(sessionStreak([day(17, 7), day(17, 8)], now), 1, 'missed goals count too: you did train');
  assert.equal(sessionStreak([day(10), day(12), day(15), day(17, 8)], now), 4);
  assert.equal(sessionStreak([day(16, 23), day(17, 0)], now), 2, 'local days, not 24 hours');
  assert.equal(sessionStreak([day(13)], now), 0, 'four days ago: over');
});

test('nextUp: walks forward from the open exercise, comes back to skipped ones, null only when all sets are ticked', () => {
  const list = [{ key: 'warm', sets: 1 }, { key: 'push', sets: 2 }, { key: 'squat', sets: 1 }];
  assert.equal(nextUp(list, {}, null), 'warm');
  assert.equal(nextUp(list, {}, 'warm'), 'push', 'a skipped warm-up does not block');
  assert.equal(nextUp(list, { push: [true] }, 'warm'), 'push', 'one of two sets is not finished');
  assert.equal(nextUp(list, { squat: [true] }, 'push'), 'warm', 'wraps to what was skipped');
  assert.equal(nextUp(list, { warm: [true], push: [true, true] }, 'squat'), 'squat', 'only the open one is left');
  assert.equal(nextUp(list, { warm: [true], push: [true, true], squat: [true] }, 'squat'), null);
  assert.equal(nextUp(list, { warm: [true], push: [true, false], squat: [true] }, null), 'push', 'an unticked set counts as left');
});

test('dayDone: only exercises whose target is reached count', () => {
  const day = planDay('beginner', 1);
  assert.deepEqual(dayDone(day, {}), { done: 0, total: day.exercises.length });
  const first = day.exercises[0];
  const full = Array.from({ length: first.sets }, (_, i) => setTarget(first, i));
  assert.equal(dayDone(day, { [first.key]: full }).done, 1);
  assert.equal(dayDone(day, { [first.key]: full.map((v) => v - 1) }).done, 0);
});
