// Onboarding input validation. Same limits as the CHECK constraints in supabase/migrations.
import { PACES, initialState, type Equipment, type Pace } from './plan.ts';
import { SEXES, type Sex } from './nutrition.ts';
import { AGE_GATE_TEXT } from './legal.ts';
import { localToday } from './dates.ts';

export const GOALS = ['lose_fat', 'build_muscle', 'get_fit'] as const;
export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type Goal = (typeof GOALS)[number];
export type Level = (typeof LEVELS)[number];
/** Shown names. IDs stay as stored: lose_fat = fat loss, build_muscle = lean bulk, get_fit = maintain. */
export const GOAL_LABELS: Record<Goal, string> = { lose_fat: 'Fat loss', build_muscle: 'Lean bulk', get_fit: 'Maintain' };

export const LIMITS = {
  weight_kg: [25, 350],
  height_cm: [100, 250],
  age: [16, 100], // MIN_AGE in legal.ts. Under-18 rules (e.g. India's DPDP) are a legal question: see docs/store-checklist.md.
} as const;

export type OnboardingInput = {
  goal?: string; level?: string; sex?: string; pace?: string; pullupBar?: boolean;
  weight: string; height: string; age: string;
};
/** Columns of public.profiles. */
export type Onboarding = { goal: Goal; level: Level; sex: Sex; weight_kg: number; height_cm: number; age: number };
/** Columns of public.transformation_plans. Equipment defaults to none. */
export type PlanChoice = { pace: Pace; equipment: Equipment[] };

/** Parses raw form strings. Returns the clean row or a map of field -> error message. */
export function parseOnboarding(input: OnboardingInput):
  | { ok: true; value: Onboarding; plan: PlanChoice }
  | { ok: false; errors: Partial<Record<keyof OnboardingInput, string>> } {
  const errors: Partial<Record<keyof OnboardingInput, string>> = {};
  const num = (key: 'weight' | 'height' | 'age', limit: keyof typeof LIMITS, integer = false) => {
    const raw = input[key].trim().replace(',', '.');
    const n = Number(raw);
    const [min, max] = LIMITS[limit];
    if (raw === '' || !Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
      errors[key] = `Enter ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}`;
    }
    return n;
  };
  const weight_kg = num('weight', 'weight_kg');
  const height_cm = num('height', 'height_cm');
  const age = num('age', 'age', true);
  // A real age under the minimum gets the age-gate message, not "enter a number".
  if (Number.isInteger(age) && age > 0 && age < LIMITS.age[0]) errors.age = AGE_GATE_TEXT;
  if (!GOALS.includes(input.goal as Goal)) errors.goal = 'Pick a goal';
  if (!LEVELS.includes(input.level as Level)) errors.level = 'Pick a level';
  if (!SEXES.includes(input.sex as Sex)) errors.sex = 'Pick one (it only changes the calorie estimate)';
  if (!PACES.includes(input.pace as Pace)) errors.pace = 'Pick a pace';

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: { goal: input.goal as Goal, level: input.level as Level, sex: input.sex as Sex, weight_kg, height_cm, age },
    plan: { pace: input.pace as Pace, equipment: input.pullupBar === true ? ['pullup_bar'] : [] },
  };
}

/** The two rows onboarding writes (phone and web), built from the raw form. Saving is in @pr/data saveOnboarding. */
export function onboardingWrites(input: OnboardingInput, userId: string, now = new Date()):
  | { ok: true; plan: { user_id: string; start_date: string; pace: Pace; equipment: Equipment[]; loads: Record<string, number> };
      profile: Onboarding & { onboarded_at: string } }
  | { ok: false; errors: Partial<Record<keyof OnboardingInput, string>> } {
  const parsed = parseOnboarding(input);
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    plan: {
      user_id: userId,
      start_date: localToday(now),
      pace: parsed.plan.pace,
      equipment: parsed.plan.equipment,
      loads: initialState({ level: parsed.value.level, equipment: parsed.plan.equipment }).loads,
    },
    profile: { ...parsed.value, onboarded_at: now.toISOString() },
  };
}
