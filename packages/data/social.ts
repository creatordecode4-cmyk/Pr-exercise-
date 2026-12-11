// Friends, battles and XP as one snapshot. Reads only, through RLS. Shared by the phone and web apps.
import type { BattleRow } from '@pr/core';
import type { SupabaseClient } from '@supabase/supabase-js';

const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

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


export async function loadSocial(db: SupabaseClient, me: string): Promise<Social> {
  const [f, c, b, r, p] = await Promise.all([
    db.from('friendships').select('user_id, friend_id, status, created_at'),
    db.from('profile_cards').select('id, display_name, avatar_url, online'),
    db.from('battles').select('id, challenger_id, opponent_id, exercise_id, duration_s, status, created_at, expires_at, winner_id, review, mode, starts_at, left_id')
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

export const name = (c: Card | undefined) => c?.display_name || 'Friend';
