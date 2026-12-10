// Onboarding input validation. Same limits as the CHECK constraints in supabase/migrations.

export const GOALS = ['lose_fat', 'build_muscle', 'get_fit'] as const;
export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type Goal = (typeof GOALS)[number];
export type Level = (typeof LEVELS)[number];

export const LIMITS = {
  weight_kg: [25, 350],
  height_cm: [100, 250],
  age: [13, 100],
} as const;

export type OnboardingInput = { goal?: string; level?: string; weight: string; height: string; age: string };
export type Onboarding = { goal: Goal; level: Level; weight_kg: number; height_cm: number; age: number };

/** Parses raw form strings. Returns the clean row or a map of field -> error message. */
export function parseOnboarding(input: OnboardingInput):
  | { ok: true; value: Onboarding }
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
  if (!GOALS.includes(input.goal as Goal)) errors.goal = 'Pick a goal';
  if (!LEVELS.includes(input.level as Level)) errors.level = 'Pick a level';

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { goal: input.goal as Goal, level: input.level as Level, weight_kg, height_cm, age } };
}
