// Friends + battles data. Reads go through RLS; every write is a server function that checks the caller.
import { track } from './telemetry';
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import { loadSocial, type Card, type Social } from '@pr/data';
import type { BattleRow } from '@pr/core';
import { supabase } from './supabase';

const need = () => {
  if (!supabase) throw new Error('Backend not configured');
  return supabase;
};
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

export { name, type Card, type Social } from '@pr/data';

/** Loads on focus (and marks you online), with a manual reload. */
export function useSocial(me: string | undefined) {
  const [data, setData] = useState<Social | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!me || !supabase) return;
    supabase.rpc('touch_presence').then(() => undefined, () => undefined); // best effort: presence is cosmetic
    try {
      setData(await loadSocial(need(), me));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [me]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return { data, error, reload };
}


// ---------- friends ----------

export async function requestFriend(username: string): Promise<Card> {
  const { data, error } = await need().rpc('request_friend', { p_username: username });
  fail(error);
  return { ...(data as Card), online: null };
}
export async function acceptFriend(me: string, them: string) {
  fail((await need().from('friendships').update({ status: 'accepted' }).eq('user_id', them).eq('friend_id', me)).error);
}
/** Decline a request, cancel yours, or remove a friend: the row goes either way. */
export async function removeFriend(me: string, them: string) {
  fail((await need().from('friendships').delete()
    .or(`and(user_id.eq.${me},friend_id.eq.${them}),and(user_id.eq.${them},friend_id.eq.${me})`)).error);
}
/** Opens the app on the Friends screen with your username filled in. */
export const inviteLink = (username: string) => Linking.createURL('/friends', { queryParams: { add: username } });

// ---------- battles ----------

export async function sendChallenge(opponent: string, exerciseId: string, seconds: number): Promise<string> {
  const { data, error } = await need().rpc('send_challenge', { p_opponent: opponent, p_exercise: exerciseId, p_duration: seconds });
  fail(error);
  track('battle.sent', { live: false, seconds });
  return data as string;
}
/** Live: both play at the same time. The friend has 10 minutes to accept. */
export async function sendLiveChallenge(opponent: string, exerciseId: string, seconds: number): Promise<string> {
  const { data, error } = await need().rpc('send_live_challenge', { p_opponent: opponent, p_exercise: exerciseId, p_duration: seconds });
  fail(error);
  track('battle.sent', { live: true, seconds });
  return data as string;
}
export async function respondChallenge(battleId: string, accept: boolean) {
  fail((await need().rpc('respond_challenge', { p_battle: battleId, p_accept: accept })).error);
}
export const refereePath = (b: Pick<BattleRow, 'id' | 'exercise_id' | 'duration_s' | 'mode'>) =>
  `/referee/${b.exercise_id}?battle=${b.id}&seconds=${b.duration_s}${b.mode === 'live' ? '&live=1' : ''}` as const;
