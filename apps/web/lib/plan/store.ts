// Solo plan progress: the server (user_plan / plan_sessions) when its tables exist, else this device.
// Every finished session is written on this device FIRST (never lost), then sent to the server. While the tables are
// missing or the network is down, the device copy is used and marked "dirty"; the next load that reaches the server
// sends it up, so switching to the database is automatic once the migration is applied.
// No @pr/core runtime import here (unit-tested with plain node): the parser is passed in.
import type { LevelState, PlanDayNo, PlanLevel, PlanResults } from '@pr/core';

export type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const STATE_KEY = 'pr.plan.state.v1';
export const SESSIONS_KEY = 'pr.plan.sessions.v1';
export const DIRTY_KEY = 'pr.plan.dirty.v1';
export const DRAFT_KEY = 'pr.plan.draft.v1';
/** Device copy keeps at most this many sessions (enough for the streak and a retry backlog). */
export const MAX_LOCAL_SESSIONS = 120;

export type LocalSession = { at: string; level: PlanLevel; day: PlanDayNo; goalMet: boolean; results: PlanResults; synced: boolean };

/** The server side, wrapped by the page around @pr/data. Any throw = not saved there. */
export type Remote = {
  load(): Promise<unknown | null>;
  saveSession(s: Omit<LocalSession, 'at' | 'synced'> & { state: LevelState }): Promise<void>;
  saveState(s: LevelState): Promise<void>;
  dates(): Promise<string[]>;
};

export type Source = 'server' | 'device';
export type Loaded = { state: LevelState; source: Source; dates: string[]; note: string | null };

const read = <T>(kv: KV, key: string, fallback: T): T => {
  try { const raw = kv.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
};
const write = (kv: KV, key: string, v: unknown): boolean => {
  try { kv.setItem(key, JSON.stringify(v)); return true; } catch { return false; }
};

export const localSessions = (kv: KV): LocalSession[] => {
  const v = read<unknown>(kv, SESSIONS_KEY, []);
  return Array.isArray(v) ? (v as LocalSession[]).filter((s) => s && typeof s.at === 'string') : [];
};

/** Why the device copy is in use, in words for people. */
export function deviceNote(e: unknown): string {
  if (e && typeof e === 'object' && (e as Error).name === 'PlanTableMissing') return 'Progress is kept on this device for now.';
  return 'Could not reach the server. Progress is kept on this device for now.';
}

/** Loads the plan. Never throws: falls back to the device copy. */
export async function loadPlan(kv: KV, remote: Remote | null, parse: (v: unknown) => LevelState): Promise<Loaded> {
  const local = parse(read<unknown>(kv, STATE_KEY, null));
  const hasLocal = read<unknown>(kv, STATE_KEY, null) !== null;
  const localDates = localSessions(kv).map((s) => s.at);
  if (!remote) return { state: local, source: 'device', dates: localDates, note: 'Progress is kept on this device.' };
  try {
    const row = await remote.load();
    const dirty = read<boolean>(kv, DIRTY_KEY, false) === true;
    let state = row ? parse(row) : local;
    // Device has newer progress (saved while the server was missing) or the server has no row yet: send it up.
    if ((dirty || !row) && hasLocal) {
      for (const s of localSessions(kv).filter((x) => !x.synced)) {
        await remote.saveSession({ level: s.level, day: s.day, goalMet: s.goalMet, results: s.results, state: local });
        markSynced(kv, s.at);
      }
      await remote.saveState(local);
      state = local;
      try { kv.removeItem(DIRTY_KEY); } catch { /* ignore */ }
    }
    write(kv, STATE_KEY, state);
    const dates = await remote.dates().catch(() => [] as string[]);
    return { state, source: 'server', dates: [...dates, ...localDates], note: null };
  } catch (e) {
    return { state: local, source: 'device', dates: localDates, note: deviceNote(e) };
  }
}

function markSynced(kv: KV, at: string) {
  write(kv, SESSIONS_KEY, localSessions(kv).map((s) => (s.at === at ? { ...s, synced: true } : s)));
}

export type Recorded = { savedOnServer: boolean; savedOnDevice: boolean; note: string | null };

/** Records a finished session: device first, then the server. "Saved" only when the server said yes. */
export async function recordSession(
  kv: KV, remote: Remote | null, s: { level: PlanLevel; day: PlanDayNo; goalMet: boolean; results: PlanResults }, next: LevelState, now = new Date(),
): Promise<Recorded> {
  const at = now.toISOString();
  const list = [...localSessions(kv), { ...s, at, synced: false }].slice(-MAX_LOCAL_SESSIONS);
  const savedOnDevice = write(kv, SESSIONS_KEY, list) && write(kv, STATE_KEY, next);
  if (!remote) { write(kv, DIRTY_KEY, true); return { savedOnServer: false, savedOnDevice, note: 'Saved on this device.' }; }
  try {
    await remote.saveSession({ ...s, state: next });
    markSynced(kv, at);
    try { kv.removeItem(DIRTY_KEY); } catch { /* ignore */ }
    return { savedOnServer: true, savedOnDevice, note: null };
  } catch (e) {
    write(kv, DIRTY_KEY, true);
    return { savedOnServer: false, savedOnDevice, note: savedOnDevice ? deviceNote(e) : 'Not saved: this device is out of space.' };
  }
}

/** Debug-only level switch (?debug=1): resets the day and the count. */
export async function setLevelDebug(kv: KV, remote: Remote | null, level: PlanLevel): Promise<LevelState> {
  const st: LevelState = { level, nextDay: 1, hitStreak: 0 };
  write(kv, STATE_KEY, st);
  if (remote) await remote.saveState(st).catch(() => write(kv, DIRTY_KEY, true));
  return st;
}

/** In-progress set values, so a reload or a closed tab doesn't lose them. Keyed by level + day. */
export type Draft = { level: PlanLevel; day: PlanDayNo; results: PlanResults; checked: Record<string, boolean[]> };
export const loadDraft = (kv: KV, level: PlanLevel, day: PlanDayNo): Draft | null => {
  const d = read<Draft | null>(kv, DRAFT_KEY, null);
  return d && d.level === level && d.day === day && d.results && d.checked ? d : null;
};
export const saveDraft = (kv: KV, d: Draft) => write(kv, DRAFT_KEY, d);
export const clearDraft = (kv: KV) => { try { kv.removeItem(DRAFT_KEY); } catch { /* ignore */ } };

/** 'YYYY-MM-DD' in local time, for the practice streak. */
export const localDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
