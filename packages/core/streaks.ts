// Progress page maths: streak badges, the month calendar and per-week totals. Pure; dates are local 'YYYY-MM-DD'.
import { addDays, weekStart, weekday } from './dates.ts';
import type { DayStatus, PlannedDay } from './journey.ts';

/** Streak milestones (days). Unlocked by the best streak, so a reset never takes a badge away. */
export const BADGE_DAYS = [3, 7, 14, 30, 60, 100] as const;

export type Badge = { days: number; unlocked: boolean; /** Days still needed from the current streak (0 if unlocked). */ toGo: number };

export function badges(current: number, best: number): Badge[] {
  return BADGE_DAYS.map((days) => {
    const unlocked = best >= days;
    return { days, unlocked, toGo: unlocked ? 0 : days - Math.max(0, current) };
  });
}

export type CalStatus = DayStatus | 'planned' | 'none' | 'future';
export type CalDay = { date: string; status: CalStatus };

/**
 * Month grid, Monday first: rows of 7, null = padding outside the month.
 * Past days and today use their status; later days this week show 'planned' when a training day is set;
 * other later days are 'future'; days before the plan started are 'none'.
 */
export function monthGrid(month: string, today: string, statuses: readonly { date: string; status: DayStatus }[], planned: readonly PlannedDay[]): (CalDay | null)[][] {
  const first = `${month}-01`;
  const byDate = new Map(statuses.map((d) => [d.date, d.status]));
  const cells: (CalDay | null)[] = Array(weekday(first)).fill(null);
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) {
    let status: CalStatus;
    if (d <= today) status = byDate.get(d) ?? 'none';
    else status = planned.some((p) => p.date === d) ? 'planned' : 'future';
    cells.push({ date: d, status });
  }
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/** 'YYYY-MM' plus n months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Sums `value` per Monday-start week for the `n` weeks ending with today's week, oldest first. */
export function perWeek<T extends { date: string }>(rows: readonly T[], value: (r: T) => number, today: string, n = 8) {
  const last = weekStart(today);
  const weeks = Array.from({ length: n }, (_, i) => ({ monday: addDays(last, (i - n + 1) * 7), total: 0 }));
  for (const r of rows) {
    const w = weeks.find((x) => x.monday === weekStart(r.date));
    if (w) w.total += Math.max(0, value(r));
  }
  return weeks;
}
