// Daily calorie and protein ESTIMATE. Not medical advice: the app says so wherever it shows these.
import type { Goal } from './profile.ts';
import { DAYS_PER_WEEK, type Pace } from './plan.ts';

export const SEXES = ['male', 'female', 'unspecified'] as const;
export type Sex = (typeof SEXES)[number];

/** Mifflin-St Jeor resting energy, kcal/day. 'unspecified' uses the midpoint of the two constants. */
export function mifflin(weightKg: number, heightCm: number, age: number, sex: Sex): number {
  const s = sex === 'male' ? 5 : sex === 'female' ? -161 : -78;
  return 10 * weightKg + 6.25 * heightCm - 5 * age + s;
}

/** Activity multiplier from training days per week (bodyweight sessions, otherwise light activity). */
const ACTIVITY: Record<number, number> = { 3: 1.375, 4: 1.45, 5: 1.55 };
/** 6 and 7 days use the 5-day factor on purpose: these sessions are short, and too many calories is the likelier mistake. */
const activityFor = (days: number) => ACTIVITY[Math.min(5, Math.max(3, days))];
/** Shown wherever someone under 18 picks weight loss. */
export const UNDER_18_NO_CUT = 'Under 18: no calorie cut. Growing bodies need full fuel; train and eat well instead.';
/** Share of maintenance calories added (or removed). lose_fat = fat loss, build_muscle = lean bulk. */
const ADJUST: Record<Goal, Record<Pace, number>> = {
  lose_fat: { slow: -0.1, steady: -0.15, fast: -0.2 },
  build_muscle: { slow: 0.05, steady: 0.08, fast: 0.1 },
  get_fit: { slow: 0, steady: 0, fast: 0 },
};
/** Protein g per kg of reference weight. */
const PROTEIN: Record<Goal, number> = { lose_fat: 2.0, build_muscle: 1.8, get_fit: 1.6 };
/** Absolute calorie floor, whatever the maths says. */
export const MIN_KCAL = 1200;
/** Losing more than this share of body weight per week counts as very fast. */
export const MAX_WEEKLY_LOSS = 0.01;
const KCAL_PER_KG = 7700;

export type Targets = {
  kcal: number;
  proteinG: number;
  bmr: number;
  maintenance: number;
  bmi: number;
  /** The goal used. May differ from the chosen one when it isn't safe (e.g. weight loss when underweight). */
  goal: Goal;
  warnings: string[];
};

/** `days`: training days a week when the user told us (3-7); left out = the pace's own number. */
export function dailyTargets(p: { weightKg: number; heightCm: number; age: number; sex: Sex; goal: Goal; pace: Pace; days?: number }): Targets {
  const warnings: string[] = [];
  const m = p.heightCm / 100;
  const bmi = p.weightKg / (m * m);
  let goal = p.goal;

  if (bmi < 16 || bmi >= 40) warnings.push(`Your BMI is ${bmi.toFixed(1)}. Please check with a doctor before changing how you eat or train.`);
  if (goal === 'lose_fat' && bmi < 18.5) {
    goal = 'get_fit';
    warnings.push('Your BMI is under 18.5, so we set calories to maintenance instead of weight loss.');
  }
  if (goal === 'lose_fat' && p.age < 18) {
    goal = 'get_fit';
    warnings.push(UNDER_18_NO_CUT);
  }

  const bmr = mifflin(p.weightKg, p.heightCm, p.age, p.sex);
  const maintenance = bmr * activityFor(p.days ?? DAYS_PER_WEEK[p.pace]);
  let kcal = maintenance * (1 + ADJUST[goal][p.pace]);
  const floor = Math.max(MIN_KCAL, bmr);
  if (kcal < floor) {
    kcal = floor;
    warnings.push(`That cut would mean very low calories, so we kept you at ${Math.round(floor / 10) * 10} kcal. Pick a slower pace.`);
  }
  const weeklyLossKg = ((maintenance - kcal) * 7) / KCAL_PER_KG;
  if (weeklyLossKg > p.weightKg * MAX_WEEKLY_LOSS) {
    warnings.push(`This pace means about ${weeklyLossKg.toFixed(1)} kg a week, which is very fast. A slower pace keeps more muscle.`);
  }

  // Protein from a reference weight (at most BMI 25), so heavier bodies don't get extreme numbers.
  const refKg = Math.min(p.weightKg, 25 * m * m);
  return {
    kcal: Math.round(kcal / 10) * 10,
    proteinG: Math.round((refKg * PROTEIN[goal]) / 5) * 5,
    bmr: Math.round(bmr),
    maintenance: Math.round(maintenance),
    bmi: Math.round(bmi * 10) / 10,
    goal,
    warnings,
  };
}

export const NOT_MEDICAL_ADVICE =
  'Calorie and protein numbers are estimates (Mifflin-St Jeor), not medical advice. If you have a health condition, are pregnant, or have had an eating disorder, talk to a doctor first.';

/** Share of daily kcal from fat. Carbs get what's left after protein and fat. */
export const FAT_SHARE = 0.28;

/** Daily macro targets in grams from the plan's kcal and protein. Estimates, like the kcal they come from. */
export function macroTargets(kcal: number, proteinG: number) {
  const fat_g = Math.round((kcal * FAT_SHARE) / 9);
  const carbs_g = Math.max(0, Math.round((kcal - proteinG * 4 - fat_g * 9) / 4));
  return { kcal, protein_g: proteinG, carbs_g, fat_g };
}
