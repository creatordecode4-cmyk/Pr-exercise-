// Onboarding input validation. Same limits as the CHECK constraints in supabase/migrations.
import { PACES, initialState, type Equipment, type Pace } from './plan.ts';
import { SEXES, type Sex } from './nutrition.ts';
import { AGE_GATE_TEXT } from './legal.ts';
import { localToday } from './dates.ts';

/** In the order they are shown. */
export const GOALS = ['build_muscle', 'lose_fat', 'get_fit'] as const;
export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type Goal = (typeof GOALS)[number];
export type Level = (typeof LEVELS)[number];
/** Shown names. IDs stay as stored in the database. */
export const GOAL_LABELS: Record<Goal, string> = { build_muscle: 'Gain muscle / weight', lose_fat: 'Lose fat', get_fit: 'Stay fit (maintain)' };
/** The answers to the level question. */
export const LEVEL_LABELS: Record<Level, string> = {
  beginner: 'Just starting (Beginner)', intermediate: 'Training a few months (Intermediate)', advanced: 'Training 1+ year (Advanced)',
};
/** The onboarding form before the first answer (phone and web). Level starts at Beginner; goal must be picked. */
export const NEW_USER_FORM: OnboardingInput = { level: 'beginner', pace: 'steady', pullupBar: false, weight: '', height: '', age: '' };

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

/** The questions, in the order the phone asks them (one per screen). */
export const ONBOARDING_STEPS = ['goal', 'level', 'pace', 'pullupBar', 'sex', 'weight', 'height', 'age'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];
/** What is wrong with one answer, or null. Same rules as the whole form. */
export function stepError(input: OnboardingInput, step: OnboardingStep): string | null {
  const r = parseOnboarding(input);
  return r.ok ? null : r.errors[step] ?? null;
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

/**
 * Editing goal / level / pace / equipment / body stats later (Profile). Same fields and checks as onboarding
 * (parseOnboarding), but it never touches the plan's start date, loads or onboarded_at: rewriting those would
 * wipe the streak history and training loads. Returns the profile columns, and pace / equipment only if changed.
 */
export function profileEdit(input: OnboardingInput, current: { pace: Pace; equipment: readonly Equipment[] }):
  | { ok: true; profile: Onboarding; pace: Pace | null; equipment: Equipment[] | null }
  | { ok: false; errors: Partial<Record<keyof OnboardingInput, string>> } {
  const parsed = parseOnboarding(input);
  if (!parsed.ok) return parsed;
  const { pace, equipment } = parsed.plan;
  const sameEq = equipment.length === current.equipment.length && equipment.every((e) => current.equipment.includes(e));
  return { ok: true, profile: parsed.value, pace: pace === current.pace ? null : pace, equipment: sameEq ? null : equipment };
}

/** Same limits as the profiles CHECKs: display name up to 40 characters, username ^[a-z0-9_]{3,20}$ (unique). */
export function parseDetails(input: { name: string; username: string }):
  | { ok: true; value: { display_name: string; username: string } }
  | { ok: false; errors: Partial<Record<'name' | 'username', string>> } {
  const errors: Partial<Record<'name' | 'username', string>> = {};
  const display_name = input.name.trim().replace(/\s+/g, ' ');
  const username = input.username.trim().replace(/^@/, '').toLowerCase();
  if (!display_name) errors.name = 'Enter a name';
  else if (display_name.length > 40) errors.name = 'Up to 40 characters';
  if (!/^[a-z0-9_]{3,20}$/.test(username)) errors.username = '3 to 20 characters: letters, numbers and _';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { display_name, username } };
}

/** What the greeting calls you: the first word of your saved name (like "Hello, Alex"), or null when there is none.
 *  The full name is unchanged and still shown on Profile. Long single words are cut at 18 characters. */
export function greetName(displayName: string | null | undefined): string | null {
  const first = (displayName ?? '').trim().split(/\s+/)[0] ?? '';
  if (!first) return null;
  return first.length > 18 ? `${first.slice(0, 17)}…` : first;
}

/** One capital letter for the avatar circle (first letter of the name, else of the username), or null. */
export function initialOf(displayName: string | null | undefined, username?: string | null): string | null {
  const c = [...((displayName ?? '').trim() || (username ?? '').trim())][0];
  return c ? c.toLocaleUpperCase() : null;
}
