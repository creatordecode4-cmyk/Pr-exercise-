// Train tab storage: the level-plan practice, ON THIS PHONE ONLY (no network, no XP, no rank).
// "Saved" is only said when the phone's storage really took the write.
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  PRACTICE_DRAFT_KEY, PRACTICE_PARKED_KEY, PRACTICE_SESSIONS_KEY, PRACTICE_STATE_KEY, addSession, draftFor, parseLevelProgress,
  parseSessions, planDay, practiceDraftKey, sessionStreak, switchLevel, tickedResults, trainedDays,
  type LevelDay, type LevelProgress, type LevelState, type PlanDayNo, type PlanLevel, type PlanResults, type PracticeDraft, type PracticeSession,
} from '@pr/core';

export async function read(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null; // broken storage: start clean rather than crash the tab
  }
}
export async function write(key: string, v: unknown): Promise<boolean> {
  try { await AsyncStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; }
}

export type PracticeData = { progress: LevelProgress; sessions: PracticeSession[] };

/** `start`: the level to open with when nothing is saved yet (the profile level). */
export async function loadPractice(start: PlanLevel = 'beginner'): Promise<PracticeData> {
  const [st, parked, list] = await Promise.all([read(PRACTICE_STATE_KEY), read(PRACTICE_PARKED_KEY), read(PRACTICE_SESSIONS_KEY)]);
  return { progress: parseLevelProgress(st, parked, start), sessions: parseSessions(list) };
}

/** Other levels first: if the second write fails, nothing you had is lost. */
export const saveProgress = async (p: LevelProgress) => (await write(PRACTICE_PARKED_KEY, p.parked)) && (await write(PRACTICE_STATE_KEY, p.current));

/** Writes the finished session and the next plan state. true only when every write worked. */
export async function recordPractice(
  sessions: readonly PracticeSession[], s: { level: PlanLevel; day: PlanDayNo; goalMet: boolean; results: PlanResults }, next: LevelProgress, now = new Date(),
): Promise<{ saved: boolean; sessions: PracticeSession[] }> {
  const list = addSession(sessions, { ...s, at: now.toISOString() });
  const saved = (await write(PRACTICE_SESSIONS_KEY, list)) && (await saveProgress(next));
  return { saved, sessions: saved ? list : [...sessions] };
}

// One draft per level, so ticks at one level survive a look at another.
export const loadDraft = async (level: PlanLevel, day: PlanDayNo) =>
  draftFor(await read(practiceDraftKey(level)), level, day) ?? draftFor(await read(PRACTICE_DRAFT_KEY), level, day);
export const saveDraft = (d: PracticeDraft) => write(practiceDraftKey(d.level), d);
export async function clearDraft(level: PlanLevel): Promise<void> {
  const old = (await read(PRACTICE_DRAFT_KEY)) as { level?: unknown } | null;
  const keys = [practiceDraftKey(level), ...(old?.level === level ? [PRACTICE_DRAFT_KEY] : [])];
  await Promise.all(keys.map((k) => AsyncStorage.removeItem(k).catch(() => {})));
}

export type TodayPlan = { state: LevelState; day: LevelDay; results: PlanResults; streak: number; /** Days trained this week. */ trained: number };

/** Today's session and streak exactly as Train shows them (same saved level, day, ticks and sessions). null while the phone's storage is read. */
export function useTodayPlan(start: PlanLevel | undefined): TodayPlan | null {
  const [plan, setPlan] = useState<TodayPlan | null>(null);
  useFocusEffect(useCallback(() => {
    let live = true;
    (async () => {
      const { progress: { current: state }, sessions } = await loadPractice(start);
      const d = await loadDraft(state.level, state.nextDay);
      const day = planDay(state.level, state.nextDay);
      if (live) setPlan({ state, day, results: tickedResults(day, d?.results ?? {}, d?.checked ?? {}), streak: sessionStreak(sessions), trained: trainedDays(sessions) });
    })();
    return () => { live = false; };
  }, [start]));
  return plan;
}

/** Onboarding or the check-in picked `level`: Train opens there, even if this phone was training another level (that one is kept). */
export async function openAtLevel(level: PlanLevel): Promise<{ state: LevelState; saved: boolean }> {
  const { progress } = await loadPractice(level);
  if (progress.current.level === level) return { state: progress.current, saved: true };
  const next = switchLevel(progress, level);
  return { state: next.current, saved: await saveProgress(next) };
}
