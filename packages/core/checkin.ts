// The short check-in existing users answer once: goal, target weight, level, training days. Saved ON THE PHONE ONLY, one
// entry per account; nothing is sent. Pure: the phone reads and writes storage (apps/mobile/src/lib/checkin.ts).
import { GOALS, LEVELS, LIMITS, type Goal, type Level } from './profile.ts';
import { weekStart, localToday } from './dates.ts';
import type { PracticeSession } from './practice.ts';

export const checkInKey = (userId: string) => `pr.checkin.v1.${userId}`;
export const TRAINING_DAYS = [3, 4, 5, 6, 7] as const;
export const ADULT_AGE = 18;
/** The plan does not follow these two answers: say so where they are asked. */
export const LEVEL_NOTE = 'Everyone starts the Workout Plan at Beginner and unlocks the next level there.';
export const DAYS_NOTE = 'The Workout Plan trains Monday to Wednesday. This answer is for your calorie estimate.';
export const REST_DAY_TIP = 'Keep at least 1 rest day a week. Muscles grow while you rest.';
export const NO_REST_DAY = '7 days leaves no rest day. We advise 6 at most: rest one day, or make one day very light.';

/** targetKg: null = not asked (under 18, or no age / weight on the profile). */
export type CheckIn = { goal: Goal; targetKg: number | null; level: Level; days: number };
/** What storage holds. `answers` null = the user skipped the questions: they are not asked again. */
export type CheckInRecord = { at: string; answers: CheckIn | null };
export type Body = { age?: number | null; weight_kg?: number | null; height_cm?: number | null };

/** A target weight is only for adults: under 18, or age unknown, never. */
export const mayHaveTarget = (b: Body) => typeof b.age === 'number' && b.age >= ADULT_AGE;
export const CHECKIN_STEPS = ['goal', 'target', 'level', 'days'] as const;
export type CheckInStep = (typeof CHECKIN_STEPS)[number];
export const checkInSteps = (b: Body): CheckInStep[] => CHECKIN_STEPS.filter((s) => s !== 'target' || (mayHaveTarget(b) && !!b.weight_kg));

/** Stay fit: the target may differ from today's weight by this much. */
export const KEEP_WEIGHT_KG = 3;
const one = (n: number) => Math.round(n * 10) / 10;

/** The target weight as typed: a number that fits the goal, or what is wrong with it. Never helps anyone get underweight (BMI 18.5). */
export function parseTarget(raw: string, goal: Goal, b: Body): { ok: true; kg: number } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  const [min, max] = LIMITS.weight_kg;
  const text = raw.trim().replace(',', '.');
  const kg = one(Number(text));
  if (text === '' || !Number.isFinite(kg) || kg < min || kg > max) return no(`Enter a number from ${min} to ${max}`);
  const now = b.weight_kg;
  if (!now) return { ok: true, kg };
  const lowest = b.height_cm ? Math.ceil(18.5 * (b.height_cm / 100) ** 2 * 10) / 10 : null;
  if (goal === 'lose_fat') {
    if (lowest !== null && now <= lowest) return no('Losing weight is not healthy at your height and weight. Go back and pick another goal');
    if (kg >= now) return no(`To lose fat, enter less than your weight now (${one(now)} kg)`);
  }
  if (goal === 'build_muscle' && kg <= now) return no(`To gain, enter more than your weight now (${one(now)} kg)`);
  if (goal === 'get_fit' && Math.abs(kg - now) > KEEP_WEIGHT_KG) return no(`Stay fit means about the same weight (${one(now)} kg). For a bigger change, pick another goal`);
  if (lowest !== null && kg < lowest && kg < now) return no(`Too low for your height. The lowest healthy weight is about ${lowest} kg`);
  return { ok: true, kg };
}

/** Storage -> record. null = never asked (or broken: asked again). Under 18 a target weight is dropped, whatever is stored. */
export function parseCheckIn(v: unknown, b: Body): CheckInRecord | null {
  const r = v as Partial<CheckInRecord> | null;
  if (!r || typeof r !== 'object' || typeof r.at !== 'string') return null;
  if (r.answers === null) return { at: r.at, answers: null };
  const a = r.answers as Partial<CheckIn> | undefined;
  if (!a || !GOALS.includes(a.goal as Goal) || !LEVELS.includes(a.level as Level) || !(TRAINING_DAYS as readonly unknown[]).includes(a.days)) return null;
  const t = a.targetKg;
  const target = mayHaveTarget(b) && typeof t === 'number' && t >= LIMITS.weight_kg[0] && t <= LIMITS.weight_kg[1] ? t : null;
  return { at: r.at, answers: { goal: a.goal as Goal, level: a.level as Level, days: a.days as number, targetKg: target } };
}

/** Details edited later in Settings win over the old answers. A new goal drops the old target weight: it was for the other goal. */
export const withEdit = (a: CheckIn, e: { goal: Goal; level: Level; days: number | null }): CheckIn =>
  ({ goal: e.goal, level: e.level, days: e.days ?? a.days, targetKg: e.goal === a.goal ? a.targetKg : null });

/** "Target 70 kg · 8 kg to go", or null without a target. */
export function targetLine(a: CheckIn, weightKg: number | null | undefined): string | null {
  if (a.targetKg === null) return null;
  const left = weightKg ? one(Math.abs(weightKg - a.targetKg)) : 0;
  return `Target ${a.targetKg} kg${left && a.goal !== 'get_fit' ? ` · ${left} kg to go` : ''}`;
}

/** Different days with a finished practice this week (Monday to today). */
export function trainedDays(list: readonly PracticeSession[], now = new Date()): number {
  const today = localToday(now), monday = weekStart(today);
  return new Set(list.map((s) => localToday(new Date(s.at))).filter((d) => d >= monday && d <= today)).size;
}
