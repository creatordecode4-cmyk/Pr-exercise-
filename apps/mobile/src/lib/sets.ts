// Sets: start a server session, then upload rep results only (never video) and get XP back.
// A finished set is saved on the phone first, so a dropped connection never loses it.
import { track } from './telemetry';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MatchFlags, RecentSet, referee } from '@pr/core';
import { supabase } from './supabase';

const KEY = 'pr.pendingSets.v1';

export type PendingSet = {
  sessionId: string;
  exerciseId: string;
  reps: referee.RepEvent[];
  /** Battle sets also carry the referee version and `approximate` (MatchFlags). */
  flags: referee.IntegrityFlags | MatchFlags;
  /** Set for a battle set: finished with submit_battle_set (the server judges), never finish_session. */
  battleId?: string;
  /** Live battle: finished with submit_live_set. */
  live?: boolean;
};

export type Upload =
  | { state: 'saved'; xp: number | null; tier: string | null; capped: boolean }
  | { state: 'pending'; error: string };

/** Creates the session row. Server time starts here; it caps how many reps can earn XP. */
export async function startSession(exerciseId: string): Promise<string> {
  if (!supabase) throw new Error('Backend not configured');
  const { data, error } = await supabase.from('workout_sessions').insert({ exercise_id: exerciseId }).select('id').single();
  if (error || !data) throw new Error(error?.message ?? 'Could not start the set');
  return data.id as string;
}

/** Opens (or re-opens) your set for a battle. The server checks it is your turn and not expired. */
export async function startBattleSet(battleId: string): Promise<string> {
  if (!supabase) throw new Error('Backend not configured');
  const { data, error } = await supabase.rpc('start_battle_set', { p_battle: battleId });
  if (error || !data) throw new Error(error?.message ?? 'Could not start the set');
  return data as string;
}

async function readPending(): Promise<PendingSet[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as PendingSet[]) : [];
  } catch {
    return []; // corrupt storage: better to lose a queue than to crash the app on every finish
  }
}
const writePending = (list: PendingSet[]) => AsyncStorage.setItem(KEY, JSON.stringify(list));

async function upload(set: PendingSet): Promise<Upload> {
  if (!supabase) return { state: 'pending', error: 'Backend not configured' };
  if (set.reps.length) {
    const rows = set.reps.map((r) => ({ session_id: set.sessionId, ...r }));
    // A retry after a half-finished upload re-sends rows the server already has: skip those.
    const { error } = await supabase.from('rep_events').upsert(rows, { onConflict: 'session_id,rep_no', ignoreDuplicates: true });
    if (error) return { state: 'pending', error: error.message };
  }
  const submit = (flags: PendingSet['flags']) => set.battleId
    ? supabase!.rpc(set.live ? 'submit_live_set' : 'submit_battle_set', { p_battle: set.battleId, p_flags: flags })
    : supabase!.rpc('finish_session', { p_session_id: set.sessionId, p_flags: flags });
  let { data, error } = await submit(set.flags);
  // A server without migration 20261221000000 refuses the 'referee' version key. It is information only, so the set
  // is sent again without it. 'approximate' is never dropped: such a set waits until the server takes it.
  if (error && /unknown flag referee/.test(error.message) && 'referee' in set.flags) {
    const { referee: _version, ...rest } = set.flags as MatchFlags;
    ({ data, error } = await submit(rest));
  }
  if (error) {
    // Finished by an earlier try whose answer got lost: the XP is already in.
    if (/already finished|already over/.test(error.message)) return { state: 'saved', xp: null, tier: null, capped: false };
    return { state: 'pending', error: error.message };
  }
  if (set.battleId) return { state: 'saved', xp: null, tier: null, capped: false }; // battle XP comes with the result
  const r = data as { xp_gained: number; tier: string; capped: boolean };
  return { state: 'saved', xp: r.xp_gained, tier: r.tier, capped: r.capped };
}

/** Saves the set on the phone, then tries to upload it. */
export async function finishSet(set: PendingSet): Promise<Upload> {
  await writePending([...(await readPending()).filter((p) => p.sessionId !== set.sessionId), set]);
  const r = await retry(set.sessionId);
  track('set.finished', { reps: set.reps.length, battle: !!set.battleId, live: !!set.live, saved: r.state === 'saved' });
  return r;
}

/** Uploads one saved set (or all, with no id). Returns the result for that set. */
export async function retry(sessionId?: string): Promise<Upload> {
  const list = await readPending();
  let mine: Upload = { state: 'saved', xp: null, tier: null, capped: false };
  const left: PendingSet[] = [];
  for (const set of list) {
    if (sessionId && set.sessionId !== sessionId) {
      left.push(set);
      continue;
    }
    const r = await upload(set).catch((e: unknown): Upload => ({ state: 'pending', error: String(e) }));
    if (r.state === 'pending') left.push(set);
    if (!sessionId || set.sessionId === sessionId) mine = r;
  }
  await writePending(left);
  return mine;
}

// ---------- last finished set, for the summary screen ----------

export type LastSet = {
  exerciseId: string;
  exerciseName: string;
  kind: 'reps' | 'hold';
  secondsPerRep: number;
  result: referee.SetResult;
  sessionId: string;
  upload: Upload | null;
  recordingSaved: string | null;
};
let last: LastSet | null = null;
export const getLastSet = () => last;
export const setLastSet = (s: LastSet | null) => { last = s; };

// ---------- recent results per exercise, on the phone only (the practice bot's target) ----------

const RECENT_KEY = 'pr.recentSets.v1';
const RECENT_KEEP = 5;
type RecentStore = Record<string, RecentSet[]>;

async function readRecent(): Promise<RecentStore> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_KEY);
    const v = raw ? JSON.parse(raw) : {};
    return v && typeof v === 'object' ? (v as RecentStore) : {};
  } catch {
    return {};
  }
}

/** Remembers a finished set's valid reps (and plank seconds) on this phone. Never uploaded. */
export async function rememberSet(exerciseId: string, valid: number, holdS: number): Promise<void> {
  const all = await readRecent();
  all[exerciseId] = [...(all[exerciseId] ?? []), { valid, holdS }].slice(-RECENT_KEEP);
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(all)).catch(() => {});
}

/** Every exercise's last few sets on this phone (the Train tab's "Your best"). Never uploaded. */
export const allRecentSets = () => readRecent();

/** The last few sets of one exercise on this phone, oldest first (empty when there are none). */
export async function recentSets(exerciseId: string): Promise<RecentSet[]> {
  const list = (await readRecent())[exerciseId];
  return Array.isArray(list)
    ? list.filter((r) => r && Number.isFinite(r.valid) && Number.isFinite(r.holdS)).map((r) => ({ valid: r.valid, holdS: r.holdS }))
    : [];
}
