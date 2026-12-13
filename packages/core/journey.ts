// Turns what happened (planned days, finished sets, pauses) into day statuses, week results and the streak.
import { addDays, daysBetween, weekStart } from './dates.ts';
import { adapt, verdict, type Pace, type PlanState, type Task, type Verdict, type WeekResult } from './plan.ts';

/** One finished set: its local date, exercise, valid reps (plank: 2 s each) and mean form. `at` (start time) and `xp` come from the DB when loaded. */
export type SetLog = { date: string; exerciseId: string; validReps: number; form: number | null; at?: string; xp?: number };
/** A planned training day on a date. */
export type PlannedDay = { date: string; kind: 'train' | 'test'; tasks: readonly Task[] };
/** Inclusive date range. `to` null = still paused. */
export type Pause = { from: string; to: string | null };
export type DayStatus = 'done' | 'missed' | 'rest' | 'paused' | 'pending';

/** Plank's referee counts 1 rep per this many seconds of valid hold (exercises/plank.ts). */
export const PLANK_SECONDS_PER_REP = 2;

const inPause = (d: string, pauses: readonly Pause[]) => pauses.some((p) => d >= p.from && (p.to === null || d <= p.to));

/** How much of a task the day's sets covered, 0..1. A test task is done with any valid rep. */
export function taskShare(t: Task, sets: readonly SetLog[]): number {
  const valid = sets.filter((s) => s.exerciseId === t.exerciseId).reduce((n, s) => n + Math.max(0, s.validReps), 0);
  const amount = t.unit === 'seconds' ? valid * PLANK_SECONDS_PER_REP : valid;
  const need = t.max ? 1 : t.sets * t.target;
  return need > 0 ? Math.min(1, amount / need) : 1;
}

export const dayShare = (day: PlannedDay, sets: readonly SetLog[]) => {
  const own = sets.filter((s) => s.date === day.date);
  return day.tasks.length ? day.tasks.reduce((s, t) => s + taskShare(t, own), 0) / day.tasks.length : 1;
};

/** Status of every date from `from` to `today`. Today is 'pending' until its tasks are done. */
export function dayStatuses(from: string, today: string, planned: readonly PlannedDay[], sets: readonly SetLog[], pauses: readonly Pause[]) {
  const out: { date: string; status: DayStatus }[] = [];
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const plan = planned.find((p) => p.date === d);
    let status: DayStatus;
    if (inPause(d, pauses)) status = 'paused';
    else if (plan) status = dayShare(plan, sets) >= 1 ? 'done' : d === today ? 'pending' : 'missed';
    // Training on a rest day still counts (you did the work), it just isn't required.
    else status = sets.some((s) => s.date === d && s.validReps > 0) ? 'done' : 'rest';
    out.push({ status, date: d });
  }
  return out;
}

/**
 * Days in a row with the day's work done. Rest days, paused days and today (not over yet) don't break it.
 * One missed training day per week (Mon-Sun) is forgiven as an extra rest day; a second one resets it.
 * `best` is the longest run so far under the same rules.
 */
export function streakRuns(days: readonly { date: string; status: DayStatus }[]): { current: number; best: number } {
  let n = 0, best = 0;
  const forgiven = new Set<string>();
  for (const { date, status } of days) {
    if (status === 'done') best = Math.max(best, ++n);
    else if (status === 'missed') {
      const w = weekStart(date);
      if (forgiven.has(w)) n = 0;
      else forgiven.add(w);
    }
  }
  return { current: n, best };
}
export const streak = (days: readonly { date: string; status: DayStatus }[]) => streakRuns(days).current;

/** One day of the Home date strip. 'planned' = a training day still ahead; 'none' = before the plan started. */
export type StripDay = { date: string; status: DayStatus | 'planned' | 'none'; share: number; plan: PlannedDay | null };

/** Mon..Sun around `today`: past days and today take their status; later days show whether training is planned. */
export function weekStrip(today: string, statuses: readonly { date: string; status: DayStatus }[], planned: readonly PlannedDay[], sets: readonly SetLog[]): StripDay[] {
  const monday = weekStart(today);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const plan = planned.find((p) => p.date === date) ?? null;
    const share = plan ? dayShare(plan, sets) : sets.some((s) => s.date === date && s.validReps > 0) ? 1 : 0;
    const known = statuses.find((d) => d.date === date)?.status;
    const status = date > today ? (plan ? 'planned' : 'rest') : known ?? 'none';
    return { date, status, share, plan };
  });
}

/** How a week went, for plan.adapt(). */
export function weekResult(monday: string, planned: readonly PlannedDay[], sets: readonly SetLog[], pauses: readonly Pause[]): WeekResult {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const week = planned.filter((p) => dates.includes(p.date));
  const open = week.filter((p) => !inPause(p.date, pauses)); // paused days aren't expected
  const mine = sets.filter((s) => dates.includes(s.date) && !inPause(s.date, pauses));
  const valid = mine.filter((s) => s.validReps > 0);
  const repsWithForm = valid.filter((s) => s.form !== null);
  const totalReps = repsWithForm.reduce((n, s) => n + s.validReps, 0);
  return {
    // every planned day paused (or, with nothing planned, the whole week)
    paused: week.length ? open.length === 0 : dates.every((x) => inPause(x, pauses)),
    completion: open.length ? open.reduce((s, p) => s + dayShare(p, mine), 0) / open.length : 0,
    form: totalReps ? repsWithForm.reduce((n, s) => n + s.form! * s.validReps, 0) / totalReps : null,
    activeDays: new Set(valid.map((s) => s.date)).size,
    tested: open.some((p) => p.kind === 'test' && dayShare(p, mine) >= 1),
  };
}

/** Best valid reps (plank: seconds) in one set, per exercise. */
export function personalRecords(sets: readonly SetLog[]): Record<string, number> {
  const pr: Record<string, number> = {};
  for (const s of sets) {
    const v = s.exerciseId === 'plank' ? s.validReps * PLANK_SECONDS_PER_REP : s.validReps;
    if (v > (pr[s.exerciseId] ?? 0)) pr[s.exerciseId] = v;
  }
  return pr;
}

export const weeksBetween = (a: string, b: string) => Math.floor(daysBetween(weekStart(a), weekStart(b)) / 7);

/**
 * Closes every finished week since `from` (the Monday of the last planned week) and adapts the plan
 * once per week, in order. A long absence is just several missed weeks (cuts stop after a few).
 * Pure: the caller saves the returned state and plans the new week.
 */
export function rollover(
  state: PlanState, from: string | null, monday: string, pace: Pace,
  planned: readonly PlannedDay[], sets: readonly SetLog[], pauses: readonly Pause[],
): { state: PlanState; lastVerdict: Verdict | null } {
  let s = state;
  let lastVerdict: Verdict | null = null;
  // Guard: at most 10 years of weeks, whatever the stored date says.
  for (let w = from, i = 0; w !== null && w < monday && i < 520; w = addDays(w, 7), i++) {
    const end = addDays(w, 6);
    const r = weekResult(w, planned, sets, pauses);
    s = adapt(s, r, pace, personalRecords(sets.filter((x) => x.date <= end)));
    lastVerdict = verdict(r);
  }
  return { state: s, lastVerdict };
}

/** Numbers for stage milestones: PRs, recent form, and active days per (unpaused) week. */
export function journeyStats(start: string, monday: string, planned: readonly PlannedDay[], sets: readonly SetLog[], pauses: readonly Pause[]) {
  const weekDays: number[] = [];
  const recent: SetLog[] = [];
  for (let w = weekStart(start), i = 0; w < monday && i < 520; w = addDays(w, 7), i++) {
    const r = weekResult(w, planned, sets, pauses);
    if (!r.paused) weekDays.push(r.activeDays);
  }
  // Form over the last 4 weeks (including this one), weighted by reps.
  const since = addDays(monday, -21);
  for (const x of sets) if (x.date >= since && x.validReps > 0 && x.form !== null) recent.push(x);
  const reps = recent.reduce((n, x) => n + x.validReps, 0);
  return {
    prs: personalRecords(sets),
    form: reps ? recent.reduce((n, x) => n + x.form! * x.validReps, 0) / reps : null,
    weekDays,
  };
}
