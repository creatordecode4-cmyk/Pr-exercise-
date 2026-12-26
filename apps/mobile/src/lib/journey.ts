// Phone wrapper: the loader lives in @pr/data (shared with the web app).
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { loadJourney, setPace as setPaceDb, setPaused as setPausedDb, type Journey, type PlanRow } from '@pr/data';
import type { Pace, Profile } from '@pr/core';
import { loadCheckIn } from './checkin';
import { supabase } from './supabase';

export { exerciseName, taskText, type Journey } from '@pr/data';

const need = () => {
  if (!supabase) throw new Error('Backend not configured');
  return supabase;
};
export const setPaused = (plan: PlanRow, paused: boolean) => setPausedDb(need(), plan, paused);
export const setPace = (plan: PlanRow, pace: Pace, profile: Profile) => setPaceDb(need(), plan, pace, profile);

export function useJourney(profile: Profile | null) {
  const [data, setData] = useState<Journey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    if (!profile) return;
    // Goal and training days answered on this phone change the calorie targets shown (never the server's plan).
    loadCheckIn(profile).then((c) => loadJourney(need(), profile, c?.answers)).then((j) => { setData(j); setError(null); }, (e: Error) => setError(e.message));
  }, [profile]);
  useFocusEffect(reload); // also when coming back from a set: refresh streak and progress
  return { data, error, reload };
}
