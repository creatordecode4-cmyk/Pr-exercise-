// 1v1 battles, client side. The SERVER decides winners and XP (supabase/migrations/*_battles.sql).
// This file only turns a battle row into what the screen says. Pure: no I/O, the clock is passed in.

export const BATTLE_SECONDS = [30, 60, 90] as const;
export const EXPIRY_HOURS = 48;

export const BATTLE_RULES = [
  'Every battle is a ranked match: push-ups, squats, pull-ups or planks, counted by your camera.',
  'Same exercise, same time limit, same camera check.',
  'Only valid reps count. Form score breaks a tie.',
  'Plank: every 2 s of good hold is 1 rep, so the longest good hold wins.',
  `Your friend has ${EXPIRY_HOURS} hours to answer.`,
  'Win +120 XP, lose +30 XP (a little more or less by rank gap).',
  'Sets that look scripted are reviewed before any XP is given.',
];

/** Row of public.battles (the columns the app reads). */
export type BattleRow = {
  id: string;
  challenger_id: string;
  opponent_id: string;
  exercise_id: string;
  duration_s: number;
  status: 'pending' | 'waiting' | 'accepted' | 'declined' | 'expired' | 'done' | 'flagged' | 'live' | 'left';
  created_at: string;
  expires_at: string;
  winner_id: string | null;
  review: { user_id: string; reason: string }[];
  /** 'live': both play at the same time over Realtime. Missing on rows from before live battles = async. */
  mode?: 'async' | 'live';
  starts_at?: string | null;
  /** Live battle: the player who never submitted. */
  left_id?: string | null;
};

export type BattleState =
  | 'your_turn'   // you still have to play your set
  | 'incoming'    // a friend played; accept to answer
  | 'waiting'     // waiting for the friend
  | 'won' | 'lost' | 'draw'
  | 'review'      // judged, flagged for review: no XP yet
  | 'expired' | 'declined'
  | 'lobby'          // live: both join, pass the setup check and press Ready
  | 'live'           // live: the set is running / being judged
  | 'opponent_left' | 'you_left';

const OPEN = ['pending', 'waiting', 'accepted'];

export function battleState(b: BattleRow, me: string, now: number): BattleState {
  const mine = b.challenger_id === me;
  if (OPEN.includes(b.status) && now >= Date.parse(b.expires_at)) return 'expired';
  if (b.mode === 'live' && b.status === 'pending') return mine ? 'lobby' : 'incoming';
  if (b.mode === 'live' && b.status === 'accepted') return 'lobby';
  switch (b.status) {
    case 'live': return 'live';
    case 'left': return b.left_id === me ? 'you_left' : 'opponent_left';
    case 'pending': return mine ? 'your_turn' : 'waiting';
    case 'waiting': return mine ? 'waiting' : 'incoming';
    case 'accepted': return mine ? 'waiting' : 'your_turn';
    case 'declined': return 'declined';
    case 'expired': return 'expired';
    case 'flagged': return 'review';
    case 'done': return b.winner_id === null ? 'draw' : b.winner_id === me ? 'won' : 'lost';
  }
}

export const opponentOf = (b: BattleRow, me: string) => (b.challenger_id === me ? b.opponent_id : b.challenger_id);

/** "31 h left", "40 min left"; null once expired. */
export function timeLeft(b: BattleRow, now: number): string | null {
  const ms = Date.parse(b.expires_at) - now;
  if (ms <= 0) return null;
  return ms >= 3_600_000 ? `${Math.floor(ms / 3_600_000)} h left` : `${Math.max(1, Math.floor(ms / 60_000))} min left`;
}

export function stateText(s: BattleState, friend: string): string {
  return {
    your_turn: 'Your turn',
    incoming: `${friend} challenged you`,
    waiting: `Waiting for ${friend}`,
    won: 'You won',
    lost: `${friend} won`,
    draw: 'Draw',
    review: 'Flagged for review',
    expired: 'Expired',
    declined: 'Declined',
    lobby: 'Live: get ready',
    live: 'Live now',
    opponent_left: `${friend} left`,
    you_left: 'You left',
  }[s];
}

// ---------- replay (desktop arena) ----------

/** One rep as battle_replay() returns it. at_ms is from the start of that player's set. */
export type ReplayRep = { user_id: string; rep_no: number; valid: boolean; reason: string | null; form_score: number; at_ms: number | null };

export type ReplaySide = { valid: number; attempts: number; formPct: number | null; faults: string[] };

/**
 * What one player's panel shows `tMs` into the replay: valid reps so far, average form of the valid
 * ones, and the latest distinct fault reasons (newest first, at most 3). Reps without timing never appear.
 */
export function replayAt(reps: ReplayRep[], userId: string, tMs: number): ReplaySide {
  const seen = reps.filter((r) => r.user_id === userId && r.at_ms !== null && r.at_ms <= tMs).sort((a, b) => a.at_ms! - b.at_ms!);
  const valid = seen.filter((r) => r.valid);
  const faults: string[] = [];
  for (const r of [...seen].reverse()) {
    if (r.reason && !faults.includes(r.reason)) faults.push(r.reason);
    if (faults.length === 3) break;
  }
  return {
    valid: valid.length,
    attempts: seen.length,
    formPct: valid.length ? Math.round((valid.reduce((s, r) => s + r.form_score, 0) / valid.length) * 100) : null,
    faults,
  };
}
