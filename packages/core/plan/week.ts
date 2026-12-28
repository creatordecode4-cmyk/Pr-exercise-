// The fixed training week on the phone: Monday, Tuesday, Wednesday train; Thursday to Sunday rest. Every week.
// Dates are the phone's local 'YYYY-MM-DD' (localToday). Pure; unit-tested in week.test.ts.
import { addDays, daysBetween, localToday, weekday } from '../dates.ts';
import type { PlanDayNo } from './levels.ts';

export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
/** Monday first. The plan day trained on each weekday; null = rest. */
export const TRAINING_WEEK: readonly (PlanDayNo | null)[] = [1, 2, 3, null, null, null, null];
export const TRAINING_DAYS_A_WEEK = TRAINING_WEEK.filter(Boolean).length;

/** The plan day for a date, or null on a rest day. */
export const scheduledDay = (date: string): PlanDayNo | null => TRAINING_WEEK[weekday(date)];

export type NextWorkout = { date: string; day: PlanDayNo; /** "Monday" */ name: string };
/** The first training day after `date` (never `date` itself). */
export function nextWorkout(date: string): NextWorkout {
  let d = addDays(date, 1);
  while (scheduledDay(d) === null) d = addDays(d, 1);
  return { date: d, day: scheduledDay(d)!, name: WEEKDAY_NAMES[weekday(d)] };
}

/** Was a training day skipped between two sessions? The two dates themselves don't count. */
export const missedWorkout = (from: string, to: string): boolean => nextWorkout(from).date < to;

/** Is today's workout already finished? Another day's session finished after midnight doesn't count. */
export const doneOn = (date: string, sessions: readonly { at: string; day: PlanDayNo }[]): boolean =>
  sessions.some((s) => s.day === scheduledDay(date) && localToday(new Date(s.at)) === date);

/** A workout still going at midnight keeps its day until this hour, so the ticked sets aren't lost. */
export const LATE_NIGHT_HOUR = 3;
/** The date the open workout belongs to: today, or yesterday while a started one runs past midnight. */
export function workoutDate(open: string, started: boolean, now = new Date()): string {
  const today = localToday(now);
  return started && daysBetween(open, today) === 1 && now.getHours() < LATE_NIGHT_HOUR ? open : today;
}
