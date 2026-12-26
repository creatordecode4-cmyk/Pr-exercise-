// The check-in's answers (goal, target weight, level, training days): ON THIS PHONE ONLY, one entry per account.
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { checkInKey, parseCheckIn, withEdit, type CheckIn, type CheckInRecord, type Goal, type Level, type Profile } from '@pr/core';
import { read, write } from './practice';

export const loadCheckIn = async (p: Profile): Promise<CheckInRecord | null> => parseCheckIn(await read(checkInKey(p.id)), p);

/** Accounts already sent to the questions since the app started: if the phone can't save, Home must not loop back to them. */
const asked = new Set<string>();
export const askNow = (userId: string) => !asked.has(userId) && !!asked.add(userId);

/** true only when the phone really saved it. `answers` null = skipped. */
export async function saveCheckIn(userId: string, answers: CheckIn | null): Promise<boolean> {
  asked.add(userId);
  return write(checkInKey(userId), { at: new Date().toISOString(), answers } satisfies CheckInRecord);
}

/** After Edit my details: the newer answers win. Nothing to do for someone who never answered the check-in. */
export async function editCheckIn(p: Profile, e: { goal: Goal; level: Level; days: number | null }): Promise<boolean> {
  const old = await loadCheckIn(p);
  return old?.answers ? saveCheckIn(p.id, withEdit(old.answers, e)) : true;
}

/** undefined while the phone's storage is read; null = never asked. Read again each time the screen is shown. */
export function useCheckIn(profile: Profile | null): CheckInRecord | null | undefined {
  const [rec, setRec] = useState<CheckInRecord | null | undefined>(undefined);
  useFocusEffect(useCallback(() => {
    if (!profile) return;
    let live = true;
    void loadCheckIn(profile).then((r) => { if (live) setRec(r); });
    return () => { live = false; };
  }, [profile]));
  return rec;
}
