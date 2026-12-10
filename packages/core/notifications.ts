// Push notification rules, shared by the send-push edge function (decides) and the app (settings screen).

export const PUSH_KINDS = ['challenge_received', 'challenge_accepted', 'result_ready', 'weekly_summary'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];
export const PUSH_LABELS: Record<PushKind, string> = {
  challenge_received: 'A friend challenges you',
  challenge_accepted: 'A friend accepts your challenge',
  result_ready: 'Battle result is ready',
  weekly_summary: 'Weekly summary (Sundays)',
};

/** Columns of public.notification_prefs. Missing row = defaults (all on, quiet 22:00-08:00 UTC). */
export type PushPrefs = Record<PushKind, boolean> & { quiet_start: number; quiet_end: number; tz: string };
export const DEFAULT_PREFS: PushPrefs = {
  challenge_received: true, challenge_accepted: true, result_ready: true, weekly_summary: true,
  quiet_start: 22, quiet_end: 8, tz: 'UTC',
};

export type PushData = { exercise?: string; live?: boolean; battle?: string; sets?: number; reps?: number };
export type Decision = { send: true } | { send: false; drop: true } | { send: false; drop: false; retryAt: Date };

/** Messages older than this are no longer worth sending (a day-old "challenge received" is noise). */
const STALE_MS = 24 * 3600_000;

/** Hour (0-23) and minute in the user's time zone. Unknown zone falls back to UTC. */
export function localTime(now: Date, tz: string): { h: number; m: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  } catch {
    return { h: now.getUTCHours(), m: now.getUTCMinutes() };
  }
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { h: get('hour') % 24, m: get('minute') };
}

/** Is `h` inside [start, end)? Wraps midnight (22 -> 8). start === end: no quiet hours. */
export function inQuietHours(h: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? h >= start && h < end : h >= start || h < end;
}

/**
 * send / drop / retry later.
 * - Type turned off: drop.
 * - Older than a day: drop.
 * - Quiet hours: retry when they end, except a live invite (it expires in 10 min): drop.
 */
export function decidePush(prefs: PushPrefs | null, kind: PushKind, data: PushData, createdAt: Date, now: Date): Decision {
  const p = prefs ?? DEFAULT_PREFS;
  if (!p[kind]) return { send: false, drop: true };
  if (now.getTime() - createdAt.getTime() > STALE_MS) return { send: false, drop: true };
  const { h, m } = localTime(now, p.tz);
  if (!inQuietHours(h, p.quiet_start, p.quiet_end)) return { send: true };
  if (kind === 'challenge_received' && data.live) return { send: false, drop: true };
  const hoursLeft = (p.quiet_end - h + 24) % 24;
  return { send: false, drop: false, retryAt: new Date(now.getTime() + (hoursLeft * 60 - m) * 60_000) };
}

/** Text on the lock screen. Exercise name only: no friend names or scores leave our servers. */
export function pushText(kind: PushKind, d: PushData): { title: string; body: string } {
  const ex = d.exercise ?? 'a battle';
  switch (kind) {
    case 'challenge_received':
      return d.live
        ? { title: 'Live challenge', body: `A friend wants a live ${ex} battle now. Open within 10 minutes.` }
        : { title: 'New challenge', body: `A friend set a ${ex} score. Your turn.` };
    case 'challenge_accepted':
      return { title: 'Challenge accepted', body: `Your ${ex} challenge is on.` };
    case 'result_ready':
      return { title: 'Result ready', body: `Your ${ex} battle is judged. See who won.` };
    case 'weekly_summary': {
      const sets = d.sets ?? 0;
      return sets > 0
        ? { title: 'Your week', body: `${sets} set${sets === 1 ? '' : 's'}, ${d.reps ?? 0} clean reps. Nice work.` }
        : { title: 'New week', body: 'One short set is enough to start. No pressure.' };
    }
  }
}
