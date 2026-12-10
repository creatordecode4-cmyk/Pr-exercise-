// Live 1v1 battles, client side. PREVIEW ONLY: the server stores reps through its own time window and judges
// (supabase/migrations/*_live.sql). This file turns clocks and channel messages into what the screen shows.
// Pure: every function takes "now" as an argument, so tests use a fake clock.

/** Mirrors live_rules() in SQL. */
export const LIVE = {
  /** starts_at = both ready + this (1 s for the signal to reach both phones, then 3-2-1). */
  COUNTDOWN_MS: 4000,
  /** A player gone longer than this is shown as having left; their late reps are refused. */
  RECONNECT_MS: 15_000,
  /** The server calls a set abandoned this long after the end if it was never submitted. */
  LEAVE_MS: 60_000,
  /** A rep may claim a time at most this far ahead of the clock (network/clock slack). */
  AHEAD_MS: 2000,
} as const;

export type ClockSample = { sentAt: number; serverAt: number; receivedAt: number };

/**
 * server clock − phone clock, in ms. Uses the sample with the shortest round trip (least waiting in queues)
 * and assumes the server read its clock halfway through it. null with no usable sample.
 */
export function clockOffset(samples: readonly ClockSample[]): number | null {
  const ok = samples.filter((s) => s.receivedAt >= s.sentAt && Number.isFinite(s.serverAt));
  if (!ok.length) return null;
  const best = ok.reduce((a, b) => (b.receivedAt - b.sentAt < a.receivedAt - a.sentAt ? b : a));
  return Math.round(best.serverAt - (best.sentAt + best.receivedAt) / 2);
}

export type LivePhase =
  | { phase: 'waiting' }                                 // no start signal yet
  | { phase: 'countdown'; n: 3 | 2 | 1 | null; msToGo: number } // n null = "get ready" (more than 3 s to go)
  | { phase: 'live'; elapsedMs: number; leftMs: number }
  | { phase: 'over' };

/** Where the set is, from the server's start time. Both phones get the same answer if their offsets are right. */
export function livePhase(startsAt: number | null, localNow: number, offset: number, durationMs: number): LivePhase {
  if (startsAt === null) return { phase: 'waiting' };
  const since = localNow + offset - startsAt;
  if (since < 0) {
    const msToGo = -since;
    return { phase: 'countdown', n: msToGo > 3000 ? null : (Math.ceil(msToGo / 1000) as 1 | 2 | 3), msToGo };
  }
  if (since >= durationMs) return { phase: 'over' };
  return { phase: 'live', elapsedMs: since, leftMs: durationMs - since };
}

export type Link =
  | { state: 'waiting' }                       // the other phone hasn't joined the channel yet
  | { state: 'connected' }
  | { state: 'reconnecting'; secondsLeft: number }
  | { state: 'left' };

/** The other player's connection, from Realtime presence. goneSince = when they dropped (null if never seen / present). */
export function peerLink(present: boolean, goneSince: number | null, now: number): Link {
  if (present) return { state: 'connected' };
  if (goneSince === null) return { state: 'waiting' };
  const left = LIVE.RECONNECT_MS - (now - goneSince);
  return left > 0 ? { state: 'reconnecting', secondsLeft: Math.ceil(left / 1000) } : { state: 'left' };
}

/** One rep as it goes over the channel. Nothing else is sent: no video, no landmarks. */
export type WireRep = { n: number; v: boolean; f: number; t: number };

export const toWire = (r: { rep_no: number; valid: boolean; form_score: number; at_ms?: number }): WireRep =>
  ({ n: r.rep_no, v: r.valid, f: Math.round(r.form_score * 100) / 100, t: r.at_ms ?? 0 });

/**
 * Adds a rep from the other phone (untrusted). Refused: wrong shape, a duplicate, timed after the set,
 * timed ahead of now, or arriving after the reconnect window. sinceStartMs = server time since starts_at.
 */
export function addPeerRep(list: readonly WireRep[], msg: unknown, durationMs: number, sinceStartMs: number): WireRep[] {
  const r = msg as WireRep;
  const shaped = typeof r === 'object' && r !== null && Number.isInteger(r.n) && r.n > 0 && r.n <= 1000
    && typeof r.v === 'boolean' && typeof r.f === 'number' && r.f >= 0 && r.f <= 1 && Number.isFinite(r.t) && r.t >= 0;
  if (!shaped || list.some((x) => x.n === r.n)) return list as WireRep[];
  if (r.t > durationMs + 500 || r.t > sinceStartMs + LIVE.AHEAD_MS || sinceStartMs > durationMs + LIVE.RECONNECT_MS) return list as WireRep[];
  return [...list, { n: r.n, v: r.v, f: r.f, t: r.t }].sort((a, b) => a.n - b.n);
}

export function previewScore(reps: readonly WireRep[]) {
  const valid = reps.filter((r) => r.v);
  return { valid: valid.length, formPct: valid.length ? Math.round((valid.reduce((s, r) => s + r.f, 0) / valid.length) * 100) : null };
}

/** Same order as the server (valid reps, then form). A preview: the server's verdict can differ. */
export function previewLeader(mine: readonly WireRep[], theirs: readonly WireRep[]): 'you' | 'them' | 'tied' {
  const a = previewScore(mine), b = previewScore(theirs);
  if (a.valid !== b.valid) return a.valid > b.valid ? 'you' : 'them';
  if (a.valid && a.formPct !== b.formPct) return (a.formPct ?? 0) > (b.formPct ?? 0) ? 'you' : 'them';
  return 'tied';
}
