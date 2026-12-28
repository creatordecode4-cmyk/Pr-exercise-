// Train tab storage: the level-plan practice, ON THIS PHONE ONLY (no network, no XP, no rank).
// "Saved" is only said when the phone's storage really took the write.
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  PRACTICE_DRAFT_KEY, PRACTICE_PARKED_KEY, PRACTICE_SESSIONS_KEY, PRACTICE_STATE_KEY, PRACTICE_UNLOCKED_KEY, addSession, doneOn, draftFor,
  earnedLevel, localToday, nextWorkout, parseLevelProgress, parseSessions, planDay, practiceDraftKey, scheduledDay, sessionStreak, tickedResults, trainedDays, workoutDate,
  type LevelDay, type LevelProgress, type LevelState, type NextWorkout, type PlanDayNo, type PlanLevel, type PlanResults, type PracticeDraft, type PracticeSession,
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

/** Everyone starts at Beginner; the levels above open only when earned (phones from before the lock: read from their saved sessions). */
export async function loadPractice(): Promise<PracticeData> {
  const [st, parked, unlocked, list] = await Promise.all([read(PRACTICE_STATE_KEY), read(PRACTICE_PARKED_KEY), read(PRACTICE_UNLOCKED_KEY), read(PRACTICE_SESSIONS_KEY)]);
  const sessions = parseSessions(list);
  return { progress: parseLevelProgress(st, parked, unlocked, earnedLevel(sessions)), sessions };
}

/** The level being trained goes last: if an earlier write fails, nothing you had is lost. */
export const saveProgress = async (p: LevelProgress) =>
  (await write(PRACTICE_UNLOCKED_KEY, p.unlocked)) && (await write(PRACTICE_PARKED_KEY, p.parked)) && (await write(PRACTICE_STATE_KEY, p.current));

/** Writes the finished session and the next plan state. true only when every write worked. */
export async function recordPractice(
  sessions: readonly PracticeSession[], s: { level: PlanLevel; day: PlanDayNo; goalMet: boolean; results: PlanResults }, next: LevelProgress, now = new Date(),
): Promise<{ saved: boolean; sessions: PracticeSession[] }> {
  const list = addSession(sessions, { ...s, at: now.toISOString() });
  const saved = (await write(PRACTICE_SESSIONS_KEY, list)) && (await saveProgress(next));
  return { saved, sessions: saved ? list : [...sessions] };
}

// One draft per level, so ticks at one level survive a look at another.
export const loadDraft = async (level: PlanLevel, day: PlanDayNo, date: string) => draftFor(await read(practiceDraftKey(level)), level, day, date);
export const saveDraft = (d: PracticeDraft) => write(practiceDraftKey(d.level), d);
export async function clearDraft(level: PlanLevel): Promise<void> {
  await Promise.all([practiceDraftKey(level), PRACTICE_DRAFT_KEY].map((k) => AsyncStorage.removeItem(k).catch(() => {})));
}

/**
 * The phone's local date. It changes at midnight and when the app comes back to the front, so yesterday's workout never
 * stays on screen. `started`: sets are ticked, so a workout running past midnight keeps its day for a while (workoutDate).
 */
export function useWorkoutDate(started = false): string {
  const [date, setDate] = useState(() => localToday());
  useEffect(() => {
    const check = () => setDate((d) => workoutDate(d, started));
    check();
    const t = setInterval(check, 30_000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [started]);
  return date;
}

export type TodayPlan = {
  state: LevelState;
  /** Today's workout, or null on a rest day. */
  day: LevelDay | null;
  /** Today's workout is finished. */
  done: boolean;
  next: NextWorkout;
  results: PlanResults;
  streak: number;
  /** Days trained this week. */
  trained: number;
};

/** Today's session and streak exactly as Train shows them (same saved level, date, ticks and sessions). null while the phone's storage is read. */
export function useTodayPlan(): TodayPlan | null {
  const today = useWorkoutDate();
  const [plan, setPlan] = useState<TodayPlan | null>(null);
  useFocusEffect(useCallback(() => {
    let live = true;
    (async () => {
      const { progress: { current: state }, sessions } = await loadPractice();
      const no = scheduledDay(today);
      const day = no && planDay(state.level, no);
      const d = no && await loadDraft(state.level, no, today);
      if (live) setPlan({
        state, day, done: doneOn(today, sessions), next: nextWorkout(today), results: day && d ? tickedResults(day, d.results, d.checked) : {},
        streak: sessionStreak(sessions), trained: trainedDays(sessions),
      });
    })();
    return () => { live = false; };
  }, [today]));
  return plan;
}
