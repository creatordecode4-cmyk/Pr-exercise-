// Train tab storage: the level-plan practice, ON THIS PHONE ONLY (no network, no XP, no rank).
// "Saved" is only said when the phone's storage really took the write.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  INITIAL_PLAN, PRACTICE_DRAFT_KEY, PRACTICE_SESSIONS_KEY, PRACTICE_STATE_KEY, addSession, draftFor, parsePlanState,
  parseSessions, type LevelState, type PlanDayNo, type PlanLevel, type PlanResults, type PracticeDraft, type PracticeSession,
} from '@pr/core';

async function read(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null; // broken storage: start clean rather than crash the tab
  }
}
async function write(key: string, v: unknown): Promise<boolean> {
  try { await AsyncStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; }
}

export type PracticeData = { state: LevelState; sessions: PracticeSession[] };

export async function loadPractice(): Promise<PracticeData> {
  const [st, list] = await Promise.all([read(PRACTICE_STATE_KEY), read(PRACTICE_SESSIONS_KEY)]);
  return { state: st ? parsePlanState(st) : INITIAL_PLAN, sessions: parseSessions(list) };
}

/** Writes the finished session and the next plan state. true only when both writes worked. */
export async function recordPractice(
  sessions: readonly PracticeSession[], s: { level: PlanLevel; day: PlanDayNo; goalMet: boolean; results: PlanResults }, next: LevelState, now = new Date(),
): Promise<{ saved: boolean; sessions: PracticeSession[] }> {
  const list = addSession(sessions, { ...s, at: now.toISOString() });
  const saved = (await write(PRACTICE_SESSIONS_KEY, list)) && (await write(PRACTICE_STATE_KEY, next));
  return { saved, sessions: saved ? list : [...sessions] };
}

export const loadDraft = async (level: PlanLevel, day: PlanDayNo) => draftFor(await read(PRACTICE_DRAFT_KEY), level, day);
export const saveDraft = (d: PracticeDraft) => write(PRACTICE_DRAFT_KEY, d);
export const clearDraft = () => AsyncStorage.removeItem(PRACTICE_DRAFT_KEY).catch(() => {});
