// Train tab on the phone: the level-plan practice (no camera), kept ON THE PHONE ONLY.
// Self-reported reps / seconds: never XP, never rank, never matchmaking, nothing is sent anywhere.
// Pure: the phone screen reads and writes storage; these helpers only shape the data.
// Same storage shapes as the web page's device copy (apps/web/lib/plan/store.ts), so the two stay readable alike.
import { LEVEL_PLANS, WARM_UP, exerciseMet, planDay, isPlanDay, isPlanLevel, practiceStreak, type LevelDay, type PlanDayNo, type PlanLevel, type PlanResults } from './plan/levels.ts';
import { CATALOG } from './catalog.ts';
import type { NextWorkout } from './plan/week.ts';
import { localToday } from './dates.ts';
import type { RecentSet } from './bot.ts';

export const PRACTICE_STATE_KEY = 'pr.plan.state.v1';
/** Where you stopped at the levels you are not training now. PRACTICE_STATE_KEY holds the current one, as before. */
export const PRACTICE_PARKED_KEY = 'pr.plan.parked.v1';
/** The highest level earned on this phone. It only goes up. */
export const PRACTICE_UNLOCKED_KEY = 'pr.plan.unlocked.v1';
export const PRACTICE_SESSIONS_KEY = 'pr.plan.sessions.v1';
/** Before levels could be switched: one draft for all levels, without a date. No longer read, only cleaned up. */
export const PRACTICE_DRAFT_KEY = 'pr.plan.draft.v1';
export const practiceDraftKey = (level: PlanLevel) => `${PRACTICE_DRAFT_KEY}.${level}`;
/** The phone keeps at most this many finished sessions (enough for the streak and the bests). */
export const MAX_PRACTICE_SESSIONS = 120;

/** One line under the Train title: what this tab is, and where ranked camera matches live. */
export const TRAIN_NOTE = 'No camera: you count your own reps. No XP, no rank, saved on this phone only. Camera practice vs a BOT is in Battle.';

export type PracticeSession = { at: string; level: PlanLevel; day: PlanDayNo; goalMet: boolean; results: PlanResults; synced: boolean };

const isAmountList = (v: unknown): v is (number | null)[] =>
  Array.isArray(v) && v.every((x) => x === null || (typeof x === 'number' && Number.isFinite(x) && x >= 0));
const parseResults = (v: unknown): PlanResults | null => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, (number | null)[]> = {};
  for (const [k, list] of Object.entries(v)) if (isAmountList(list)) out[k] = list;
  return out;
};

/** Stored sessions; anything broken is dropped (never throws). */
export function parseSessions(v: unknown): PracticeSession[] {
  if (!Array.isArray(v)) return [];
  const out: PracticeSession[] = [];
  for (const s of v) {
    if (!s || typeof s !== 'object') continue;
    const o = s as Record<string, unknown>;
    const results = parseResults(o.results);
    if (typeof o.at !== 'string' || Number.isNaN(Date.parse(o.at)) || !isPlanLevel(o.level) || !isPlanDay(o.day) || !results) continue;
    out.push({ at: o.at, level: o.level, day: o.day, goalMet: o.goalMet === true, results, synced: o.synced === true });
  }
  return out;
}

/** The list with one more finished session, keeping the newest MAX_PRACTICE_SESSIONS. */
export function addSession(list: readonly PracticeSession[], s: Omit<PracticeSession, 'synced'>, max = MAX_PRACTICE_SESSIONS): PracticeSession[] {
  return [...list, { ...s, synced: false }].slice(-max);
}

/** THE streak number, on Home and on Train: practiceStreak over the finished sessions' local dates. */
export const sessionStreak = (list: readonly PracticeSession[], now = new Date()): number =>
  practiceStreak(list.map((s) => localToday(new Date(s.at))), localToday(now));

/** In-progress sets, so leaving the tab doesn't lose them. Only for the same level, day and date: last Monday's ticks are not today's. */
export type PracticeDraft = { date: string; level: PlanLevel; day: PlanDayNo; results: PlanResults; checked: Record<string, boolean[]> };
export function draftFor(v: unknown, level: PlanLevel, day: PlanDayNo, date: string): PracticeDraft | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const results = parseResults(o.results);
  const checked = o.checked && typeof o.checked === 'object' && !Array.isArray(o.checked)
    ? Object.fromEntries(Object.entries(o.checked as object).filter(([, a]) => Array.isArray(a)).map(([k, a]) => [k, (a as unknown[]).map((x) => x === true)]))
    : null;
  return o.level === level && o.day === day && o.date === date && results && checked ? { date, level, day, results, checked } : null;
}

export type PhoneBest = {
  key: string;
  name: string;
  unit: 'reps' | 'seconds';
  /** Best valid count from the camera referee, over the sets the phone keeps (the last 5 per exercise). */
  camera: number | null;
  /** Best single set you entered yourself in a practice session (ticked sets only). */
  self: number | null;
};

const planNames = (): Map<string, { name: string; unit: 'reps' | 'seconds' }> => {
  const m = new Map<string, { name: string; unit: 'reps' | 'seconds' }>();
  for (const p of Object.values(LEVEL_PLANS)) for (const d of p.days) for (const ex of d.exercises) m.set(ex.key, { name: ex.name, unit: ex.unit });
  return m;
};

/**
 * "Your best" from what is really saved on this phone: camera sets (valid reps, or plank seconds) and ticked sets of
 * finished practice sessions. Warm-up is left out. No saved data -> an empty list (never a made-up number).
 */
export function phoneBests(recent: Readonly<Record<string, readonly RecentSet[]>>, sessions: readonly PracticeSession[]): PhoneBest[] {
  const plan = planNames();
  const rows = new Map<string, PhoneBest>();
  const row = (key: string, unit: 'reps' | 'seconds') => {
    let r = rows.get(key);
    if (!r) {
      const name = plan.get(key)?.name ?? CATALOG.find((e) => e.id === key)?.name ?? key.replace(/_/g, ' ');
      r = { key, name, unit, camera: null, self: null };
      rows.set(key, r);
    }
    return r;
  };
  for (const [key, list] of Object.entries(recent)) {
    if (!Array.isArray(list)) continue;
    const hold = key === 'plank';
    const vals = list.map((s) => (hold ? s.holdS : s.valid)).filter((n) => Number.isFinite(n) && n > 0);
    if (!vals.length) continue;
    const r = row(key, hold ? 'seconds' : 'reps');
    r.camera = Math.max(r.camera ?? 0, ...vals);
  }
  for (const s of sessions) {
    for (const [key, list] of Object.entries(s.results)) {
      if (key === WARM_UP.key) continue;
      const vals = list.filter((n): n is number => n !== null && n > 0);
      if (!vals.length) continue;
      const r = row(key, plan.get(key)?.unit ?? 'reps');
      r.self = Math.max(r.self ?? 0, ...vals);
    }
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Which exercise the pinned Workout Plan button opens: the first unfinished one after the open one, else the first
 * unfinished one. null = every set of every exercise is ticked, so the button becomes "Finish session".
 */
export function nextUp(list: readonly { key: string; sets: number }[], checks: Readonly<Record<string, readonly boolean[]>>, openKey: string | null): string | null {
  const left = (e: { key: string; sets: number }) => Array.from({ length: e.sets }, (_, i) => checks[e.key]?.[i]).some((c) => !c);
  const at = list.findIndex((e) => e.key === openKey);
  return (list.slice(at + 1).find(left) ?? list.find(left))?.key ?? null;
}

/** "Next workout: Monday · Chest & biceps" */
export const nextWorkoutLine = (next: NextWorkout, level: PlanLevel) => `Next workout: ${next.name} · ${planDay(level, next.day).title}`;

/** Real numbers for today: exercises whose target is reached, out of all of today's. */
export const dayDone = (day: LevelDay, results: PlanResults) =>
  ({ done: day.exercises.filter((ex) => exerciseMet(ex, results[ex.key])).length, total: day.exercises.length });
