// The user's answers. Goal, level and training days: on the account, with a copy on this phone. Target weight: on this phone only.
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { checkInKey, mergeAnswers, parseCheckIn, withEdit, type Answers, type CheckIn, type CheckInRecord, type Goal, type Level, type Profile, type SavedTo } from '@pr/core';
import { saveAnswers } from '@pr/data';
import { useAuth } from './auth';
import { read, write } from './practice';
import { supabase } from './supabase';

const stored = async (p: Profile) => parseCheckIn(await read(checkInKey(p.id)), p);
export const loadCheckIn = async (p: Profile): Promise<Answers> => mergeAnswers(p, await stored(p));

/** Accounts already sent to the questions since the app started: if nothing can be saved, Home must not loop back to them. */
const asked = new Set<string>();
export const askNow = (userId: string) => !asked.has(userId) && !!asked.add(userId);

/** One save at a time: the catch-up below must never land on top of newer answers. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(job: () => Promise<T>): Promise<T> => { const run = queue.then(job, job); queue = run.catch(() => {}); return run; };

async function put(userId: string, answers: CheckIn, at: string): Promise<{ to: SavedTo; phone: boolean }> {
  if (!supabase) throw new Error('Backend not configured');
  const to = await saveAnswers(supabase, userId, answers, at);
  return { to, phone: await write(checkInKey(userId), { at, answers, synced: to } satisfies CheckInRecord) };
}

/** The account first, then this phone. Throws when the account did not take it: nothing is kept then. */
export const saveCheckIn = (userId: string, answers: CheckIn) => {
  asked.add(userId);
  return inTurn(() => put(userId, answers, new Date().toISOString()));
};

/** Skipped: remembered here, and on the account when it can be. */
export async function skipCheckIn(userId: string): Promise<void> {
  asked.add(userId);
  const at = new Date().toISOString();
  await write(checkInKey(userId), { at, answers: null } satisfies CheckInRecord);
  if (supabase) await saveAnswers(supabase, userId, null, at).catch(() => {}); // not saved = asked once more on a new phone
}

/** The server already has goal and level (onboarding, Edit my details): add the days, keep the phone's copy in step.
 *  Days the account can't take now wait on the phone and go up later. false = the days are saved nowhere. */
export const keepAnswers = (userId: string, answers: CheckIn): Promise<boolean> => {
  asked.add(userId);
  return inTurn(async () => {
    const at = new Date().toISOString();
    try { const r = await put(userId, answers, at); return r.phone || r.to === 'all'; }
    catch { return write(checkInKey(userId), { at, answers, synced: 'goal' } satisfies CheckInRecord); }
  });
};

/** After Edit my details: the newer answers win. */
export async function editCheckIn(p: Profile, e: { goal: Goal; level: Level; days: number | null }): Promise<boolean> {
  const { answers } = await loadCheckIn(p);
  return answers ? keepAnswers(p.id, withEdit(answers, e)) : true;
}

/** Answers that only this phone has: send them up. Quiet: when it fails, it is tried again the next time Home is shown. */
const catchUp = (p: Profile) => inTurn(async () => {
  const phone = await stored(p);
  const m = mergeAnswers(p, phone);
  if (!m.push || !m.answers || !phone) return false;
  const r = await put(p.id, m.answers, phone.at);
  return r.phone || r.to === 'all'; // a full phone still says "send": reloading the profile then would loop
});

/** undefined while the phone's storage is read. Read again each time the screen is shown. */
export function useCheckIn(profile: Profile | null): Answers | undefined {
  const { refreshProfile } = useAuth();
  const [rec, setRec] = useState<Answers | undefined>(undefined);
  useFocusEffect(useCallback(() => {
    if (!profile) return;
    let live = true;
    void loadCheckIn(profile).then((r) => {
      if (live) setRec(r);
      if (r.push) void catchUp(profile).then((sent) => (sent ? refreshProfile() : undefined)).catch(() => {});
    });
    return () => { live = false; };
  }, [profile, refreshProfile]));
  return rec;
}
