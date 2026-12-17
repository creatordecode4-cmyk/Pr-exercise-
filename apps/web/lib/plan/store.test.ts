import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIRTY_KEY, loadDraft, loadPlan, localDate, localSessions, recordSession, saveDraft, STATE_KEY, type KV, type Remote } from './store.ts';

type St = { level: 'beginner' | 'intermediate' | 'advanced'; nextDay: 1 | 2 | 3; hitStreak: number };
const START: St = { level: 'beginner', nextDay: 1, hitStreak: 0 };
const parse = (v: unknown): St => {
  const o = (v ?? {}) as Partial<St>;
  return o.level && (o.nextDay === 1 || o.nextDay === 2 || o.nextDay === 3) ? { level: o.level, nextDay: o.nextDay, hitStreak: o.hitStreak ?? 0 } : START;
};
const kv = (): KV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const missing = () => Object.assign(new Error('Could not find the table public.user_plan'), { name: 'PlanTableMissing' });

/** Fake server. `up=false`: tables missing (every call throws PlanTableMissing). */
function server(up = true) {
  const s = { up, row: null as St | null, sessions: [] as unknown[], calls: 0 };
  const gate = () => { s.calls++; if (!s.up) throw missing(); };
  const remote: Remote = {
    async load() { gate(); return s.row; },
    async saveSession(x) { gate(); s.sessions.push(x); s.row = x.state as St; },
    async saveState(x) { gate(); s.row = x as St; },
    async dates() { gate(); return s.sessions.map(() => '2026-12-17T08:00:00.000Z'); },
  };
  return { s, remote };
}
const SESSION = { level: 'beginner' as const, day: 1 as const, goalMet: true, results: { pushup: [8, 8] } };

test('tables missing: device copy is used, no throw, honest note', async () => {
  const store = kv();
  const { remote } = server(false);
  const r = await loadPlan(store, remote, parse);
  assert.equal(r.source, 'device');
  assert.deepEqual(r.state, START);
  assert.equal(r.note, 'Progress is kept on this device for now.');
  const rec = await recordSession(store, remote, SESSION, { ...START, nextDay: 2, hitStreak: 1 });
  assert.deepEqual(rec, { savedOnServer: false, savedOnDevice: true, note: 'Progress is kept on this device for now.' });
  assert.equal(localSessions(store).length, 1);
  assert.equal(store.m.get(DIRTY_KEY), 'true');
  const again = await loadPlan(store, remote, parse);
  assert.deepEqual(again.state, { level: 'beginner', nextDay: 2, hitStreak: 1 }, 'progress survives a reload');
});

test('tables appear later: device progress is sent up once and the server is used from then on', async () => {
  const store = kv();
  const srv = server(false);
  await recordSession(store, srv.remote, SESSION, { ...START, nextDay: 2, hitStreak: 1 });
  srv.s.up = true; // migration applied
  const r = await loadPlan(store, srv.remote, parse);
  assert.equal(r.source, 'server');
  assert.deepEqual(srv.s.row, { level: 'beginner', nextDay: 2, hitStreak: 1 });
  assert.equal(srv.s.sessions.length, 1);
  assert.equal(store.m.has(DIRTY_KEY), false);
  assert.equal(localSessions(store)[0].synced, true);
  await loadPlan(store, srv.remote, parse);
  assert.equal(srv.s.sessions.length, 1, 'not sent twice');
});

test('server up: saved only when the server says yes; the server row wins on load', async () => {
  const store = kv();
  const srv = server(true);
  srv.s.row = { level: 'intermediate', nextDay: 3, hitStreak: 2 };
  const r = await loadPlan(store, srv.remote, parse);
  assert.deepEqual(r.state, srv.s.row);
  assert.equal(r.source, 'server');
  const rec = await recordSession(store, srv.remote, SESSION, { level: 'advanced', nextDay: 1, hitStreak: 0 });
  assert.equal(rec.savedOnServer, true);
  assert.deepEqual(JSON.parse(store.m.get(STATE_KEY)!), { level: 'advanced', nextDay: 1, hitStreak: 0 });
});

test('offline (network error, not a missing table): kept on the device with a different note', async () => {
  const store = kv();
  const remote: Remote = { load: () => Promise.reject(new TypeError('Failed to fetch')), saveSession: () => Promise.reject(new TypeError('Failed to fetch')), saveState: async () => {}, dates: async () => [] };
  const r = await loadPlan(store, remote, parse);
  assert.match(r.note!, /Could not reach the server/);
  const rec = await recordSession(store, remote, SESSION, START);
  assert.equal(rec.savedOnServer, false);
  assert.equal(rec.savedOnDevice, true);
});

test('broken storage never throws; draft round-trips per level and day', async () => {
  const bad: KV = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
  const r = await loadPlan(bad, null, parse);
  assert.deepEqual(r.state, START);
  const rec = await recordSession(bad, null, SESSION, START);
  assert.equal(rec.savedOnDevice, false);
  const store = kv();
  store.setItem(STATE_KEY, '{not json');
  assert.deepEqual((await loadPlan(store, null, parse)).state, START);
  saveDraft(store, { level: 'beginner', day: 2, results: { a: [3, null] }, checked: { a: [true, false] } });
  assert.deepEqual(loadDraft(store, 'beginner', 2)?.results, { a: [3, null] });
  assert.equal(loadDraft(store, 'beginner', 1), null);
  assert.equal(localDate('not a date'), '');
});
