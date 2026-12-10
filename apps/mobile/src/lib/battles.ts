// Friends + battles data. Reads go through RLS; every write is a server function that checks the caller.
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import type { BattleRow } from '@pr/core';
import { supabase } from './supabase';

/** Public card: name + avatar only (profile_cards view). online is null unless an accepted friend. */
export type Card = { id: string; display_name: string | null; avatar_url: string | null; online: boolean | null };
type Friendship = { user_id: string; friend_id: string; status: 'pending' | 'accepted'; created_at: string };

export type Social = {
  me: string;
  username: string | null;
  friends: Card[];
  /** Asked you; waiting for your answer. */
  incoming: Card[];
  /** You asked; waiting for them. */
  outgoing: Card[];
  battles: BattleRow[];
  cards: Record<string, Card>;
  /** Your per-exercise XP and your friends' (ranks: friends may read). */
  xp: Record<string, Record<string, number>>;
};

const need = () => {
  if (!supabase) throw new Error('Backend not configured');
  return supabase;
};
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

export async function loadSocial(me: string): Promise<Social> {
  const db = need();
  const [f, c, b, r, p] = await Promise.all([
    db.from('friendships').select('user_id, friend_id, status, created_at'),
    db.from('profile_cards').select('id, display_name, avatar_url, online'),
    db.from('battles').select('id, challenger_id, opponent_id, exercise_id, duration_s, status, created_at, expires_at, winner_id, review')
      .order('created_at', { ascending: false }).limit(50),
    db.from('ranks').select('user_id, exercise_id, xp'),
    db.from('profiles').select('username').eq('id', me).single(),
  ]);
  [f.error, c.error, b.error, r.error, p.error].forEach(fail);
  const cards = Object.fromEntries((c.data as Card[]).map((x) => [x.id, x]));
  const card = (id: string): Card => cards[id] ?? { id, display_name: null, avatar_url: null, online: null };
  const rows = f.data as Friendship[];
  const xp: Social['xp'] = {};
  for (const x of r.data ?? []) (xp[x.user_id] ??= {})[x.exercise_id] = x.xp;
  const other = (x: Friendship) => (x.user_id === me ? x.friend_id : x.user_id);
  return {
    me,
    username: p.data?.username ?? null,
    // Online first, then by name.
    friends: rows.filter((x) => x.status === 'accepted').map((x) => card(other(x)))
      .sort((a, b) => Number(!!b.online) - Number(!!a.online) || (a.display_name ?? '').localeCompare(b.display_name ?? '')),
    incoming: rows.filter((x) => x.status === 'pending' && x.friend_id === me).map((x) => card(x.user_id)),
    outgoing: rows.filter((x) => x.status === 'pending' && x.user_id === me).map((x) => card(x.friend_id)),
    // A friend of both players can read their battle too: the app shows only your own.
    battles: (b.data as BattleRow[]).filter((x) => me === x.challenger_id || me === x.opponent_id),
    cards,
    xp,
  };
}

/** Loads on focus (and marks you online), with a manual reload. */
export function useSocial(me: string | undefined) {
  const [data, setData] = useState<Social | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!me || !supabase) return;
    supabase.rpc('touch_presence').then(() => undefined, () => undefined); // best effort: presence is cosmetic
    try {
      setData(await loadSocial(me));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [me]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return { data, error, reload };
}

export const name = (c: Card | undefined) => c?.display_name || 'Friend';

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
  return data as string;
}
export async function respondChallenge(battleId: string, accept: boolean) {
  fail((await need().rpc('respond_challenge', { p_battle: battleId, p_accept: accept })).error);
}
export const refereePath = (b: Pick<BattleRow, 'id' | 'exercise_id' | 'duration_s'>) =>
  `/referee/${b.exercise_id}?battle=${b.id}&seconds=${b.duration_s}` as const;
