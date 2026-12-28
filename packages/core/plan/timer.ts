// The timer of one timed set (plank, wall sit, jumping jacks): 3, 2, 1, Go, then the target time counts down.
// It only keeps clock times, so it is right after the app was in the background or the phone was locked. Pure; the phone
// screen (components/SetTimer.tsx) holds one of these and asks timerView for what to show. Stopping = throwing it away.
export const LEAD = ['3', '2', '1', 'Go'] as const;

export type SetTimer = { seconds: number; startedAt: number; /** Set while paused. */ pausedAt: number | null; /** Total of the earlier pauses. */ pausedMs: number };
export type TimerView = { phase: 'lead'; text: (typeof LEAD)[number] } | { phase: 'run'; left: number } | { phase: 'done' };

export const startTimer = (seconds: number, now: number): SetTimer => ({ seconds, startedAt: now, pausedAt: null, pausedMs: 0 });

export function timerView(t: SetTimer, now: number): TimerView {
  const ms = Math.max(0, (t.pausedAt ?? now) - t.startedAt - t.pausedMs);
  const lead = Math.floor(ms / 1000);
  if (lead < LEAD.length) return { phase: 'lead', text: LEAD[lead] };
  const left = t.seconds * 1000 - (ms - LEAD.length * 1000);
  return left > 0 ? { phase: 'run', left: Math.ceil(left / 1000) } : { phase: 'done' };
}

/** A finished or already paused timer stays as it is. */
export const pauseTimer = (t: SetTimer, now: number): SetTimer =>
  t.pausedAt !== null || timerView(t, now).phase === 'done' ? t : { ...t, pausedAt: now };
export const resumeTimer = (t: SetTimer, now: number): SetTimer =>
  t.pausedAt === null ? t : { ...t, pausedAt: null, pausedMs: t.pausedMs + Math.max(0, now - t.pausedAt) };
