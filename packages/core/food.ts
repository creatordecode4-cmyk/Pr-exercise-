import { localToday } from './dates.ts';

// Meal items, portion edits and totals. Everything here is an ESTIMATE: shown rounded, never as exact.

/** Shown wherever scan numbers appear. Photo estimates are usually off by this much or more. */
export const ESTIMATE = 'Estimate, about ±12 to 20%';
/** Shown before the first scan, and as a line under the scan button. */
export const FOOD_CONSENT =
  'Food photos are sent to our server and to Anthropic (our AI provider) to estimate nutrition. ' +
  "We don't keep the photo unless you turn on \"Keep photo\".";

export const MEAL_LABELS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type MealLabel = (typeof MEAL_LABELS)[number];

export type Macros = { kcal: number; protein_g: number; carbs_g: number; fat_g: number };

/** One line on the meal. Base values are for portion 1; `portion` is what the user dialled in. */
export type MealItem = Macros & {
  key: string;
  name: string;
  grams: number;
  /** 0..1 from the model; null for items added by hand. */
  confidence: number | null;
  portion: number;
};

export const PORTION_STEP = 0.25;
export const PORTION_MIN = 0.25;
export const PORTION_MAX = 5;

let nextKey = 0;
export function newItem(x: Macros & { name: string; grams: number; confidence?: number | null }): MealItem {
  return { ...x, confidence: x.confidence ?? null, portion: 1, key: `i${++nextKey}` };
}

const clampPortion = (p: number) => Math.min(PORTION_MAX, Math.max(PORTION_MIN, Math.round(p * 100) / 100));

/** + or - one step. Snaps to the step grid so 1.1 (from a grams edit) + step = 1.25, not 1.35. */
export function stepPortion(item: MealItem, dir: 1 | -1): MealItem {
  const snapped = dir > 0 ? Math.floor(item.portion / PORTION_STEP + 1e-9) + 1 : Math.ceil(item.portion / PORTION_STEP - 1e-9) - 1;
  return { ...item, portion: clampPortion(snapped * PORTION_STEP) };
}

/** User typed a weight. Items without a base weight can't be scaled that way. */
export function withGrams(item: MealItem, grams: number): MealItem {
  if (!(item.grams > 0) || !Number.isFinite(grams) || grams <= 0) return item;
  return { ...item, portion: clampPortion(grams / item.grams) };
}

/** Values for the portion the user chose (unrounded). */
export function scaled(item: MealItem): Macros & { grams: number } {
  const p = item.portion;
  return { grams: item.grams * p, kcal: item.kcal * p, protein_g: item.protein_g * p, carbs_g: item.carbs_g * p, fat_g: item.fat_g * p };
}

export function addMacros(a: Macros, b: Macros): Macros {
  return { kcal: a.kcal + b.kcal, protein_g: a.protein_g + b.protein_g, carbs_g: a.carbs_g + b.carbs_g, fat_g: a.fat_g + b.fat_g };
}
export const ZERO: Macros = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };

/** Meal total. Recomputed from scratch on every edit, so there is no running sum to drift. */
export function mealTotals(items: MealItem[]): Macros {
  return items.map(scaled).reduce(addMacros, ZERO);
}

/** Display rounding: kcal to 10, grams to 5, macros to 1. Prefix "~" where it's shown alone. */
export const roundKcal = (k: number) => Math.round(k / 10) * 10;
export const roundGrams = (g: number) => Math.max(5, Math.round(g / 5) * 5);
export const roundMacro = (g: number) => Math.round(g);

/** "about 430-650 kcal": the ±20% band, rounded, for the headline. */
export function kcalRange(kcal: number): [number, number] {
  return [roundKcal(kcal * 0.8), roundKcal(kcal * 1.2)];
}

/** Rows for log_meal: the chosen portion, rounded to the DB's one decimal. */
export function toLogRows(items: MealItem[]) {
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return items.map((it) => {
    const s = scaled(it);
    return { name: it.name.trim().slice(0, 80), grams: r1(s.grams), kcal: r1(s.kcal), protein_g: r1(s.protein_g), carbs_g: r1(s.carbs_g), fat_g: r1(s.fat_g) };
  });
}

/** Default label from the local hour. The user can change it before logging. */
export function mealLabelAt(hour: number): MealLabel {
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 19) return 'snack';
  return 'dinner';
}

// STUB: small hand-made table for manual add, typical home/restaurant portions. Values are rounded
// estimates from common Indian (IFCT-style) and USDA-style references, not lab data. Replace with a
// real food database (and per-100 g values) before relying on manual entries. Revisit in the nutrition phase.
export const FOODS: (Macros & { name: string; grams: number; serving: string })[] = [
  { name: 'Roti / chapati', serving: '1 medium', grams: 40, kcal: 110, protein_g: 3.5, carbs_g: 22, fat_g: 1 },
  { name: 'Phulka', serving: '1 small', grams: 25, kcal: 70, protein_g: 2.5, carbs_g: 14, fat_g: 0.5 },
  { name: 'Paratha (plain)', serving: '1', grams: 90, kcal: 280, protein_g: 6, carbs_g: 36, fat_g: 12 },
  { name: 'Aloo paratha', serving: '1', grams: 130, kcal: 330, protein_g: 7, carbs_g: 45, fat_g: 13 },
  { name: 'Steamed rice', serving: '1 cup', grams: 160, kcal: 210, protein_g: 4, carbs_g: 46, fat_g: 0.5 },
  { name: 'Jeera rice', serving: '1 cup', grams: 160, kcal: 250, protein_g: 4, carbs_g: 45, fat_g: 6 },
  { name: 'Dal (toor / moong)', serving: '1 katori', grams: 150, kcal: 170, protein_g: 9, carbs_g: 22, fat_g: 5 },
  { name: 'Dal makhani', serving: '1 katori', grams: 150, kcal: 260, protein_g: 10, carbs_g: 24, fat_g: 14 },
  { name: 'Rajma', serving: '1 katori', grams: 150, kcal: 200, protein_g: 10, carbs_g: 28, fat_g: 5 },
  { name: 'Chole', serving: '1 katori', grams: 150, kcal: 230, protein_g: 10, carbs_g: 30, fat_g: 8 },
  { name: 'Mixed veg sabzi', serving: '1 katori', grams: 150, kcal: 130, protein_g: 3, carbs_g: 14, fat_g: 7 },
  { name: 'Aloo gobi', serving: '1 katori', grams: 150, kcal: 160, protein_g: 4, carbs_g: 18, fat_g: 8 },
  { name: 'Palak paneer', serving: '1 katori', grams: 150, kcal: 260, protein_g: 12, carbs_g: 8, fat_g: 20 },
  { name: 'Paneer butter masala', serving: '1 katori', grams: 150, kcal: 340, protein_g: 13, carbs_g: 12, fat_g: 27 },
  { name: 'Paneer (raw)', serving: '100 g', grams: 100, kcal: 290, protein_g: 18, carbs_g: 3, fat_g: 23 },
  { name: 'Chicken curry', serving: '1 katori', grams: 150, kcal: 260, protein_g: 22, carbs_g: 6, fat_g: 16 },
  { name: 'Chicken biryani', serving: '1 plate', grams: 300, kcal: 500, protein_g: 22, carbs_g: 60, fat_g: 18 },
  { name: 'Veg biryani', serving: '1 plate', grams: 300, kcal: 420, protein_g: 9, carbs_g: 66, fat_g: 13 },
  { name: 'Idli', serving: '1', grams: 40, kcal: 58, protein_g: 2, carbs_g: 12, fat_g: 0.3 },
  { name: 'Sambar', serving: '1 katori', grams: 150, kcal: 120, protein_g: 5, carbs_g: 17, fat_g: 4 },
  { name: 'Coconut chutney', serving: '2 tbsp', grams: 30, kcal: 70, protein_g: 1, carbs_g: 3, fat_g: 6 },
  { name: 'Plain dosa', serving: '1', grams: 100, kcal: 170, protein_g: 4, carbs_g: 28, fat_g: 5 },
  { name: 'Masala dosa', serving: '1', grams: 180, kcal: 330, protein_g: 7, carbs_g: 46, fat_g: 13 },
  { name: 'Poha', serving: '1 plate', grams: 150, kcal: 250, protein_g: 5, carbs_g: 42, fat_g: 7 },
  { name: 'Upma', serving: '1 plate', grams: 150, kcal: 230, protein_g: 5, carbs_g: 34, fat_g: 8 },
  { name: 'Samosa', serving: '1', grams: 70, kcal: 230, protein_g: 4, carbs_g: 24, fat_g: 13 },
  { name: 'Masala chai (milk, sugar)', serving: '1 cup', grams: 150, kcal: 90, protein_g: 3, carbs_g: 13, fat_g: 3 },
  { name: 'Curd / dahi', serving: '1 katori', grams: 150, kcal: 95, protein_g: 5, carbs_g: 7, fat_g: 5 },
  { name: 'Boiled egg', serving: '1', grams: 50, kcal: 75, protein_g: 6, carbs_g: 0.5, fat_g: 5 },
  { name: 'Omelette (2 eggs)', serving: '1', grams: 120, kcal: 200, protein_g: 13, carbs_g: 2, fat_g: 15 },
  { name: 'Banana', serving: '1 medium', grams: 120, kcal: 105, protein_g: 1.3, carbs_g: 27, fat_g: 0.4 },
  { name: 'Apple', serving: '1 medium', grams: 180, kcal: 95, protein_g: 0.5, carbs_g: 25, fat_g: 0.3 },
  { name: 'Grilled chicken breast', serving: '150 g', grams: 150, kcal: 250, protein_g: 46, carbs_g: 0, fat_g: 5 },
  { name: 'Oats with milk', serving: '1 bowl', grams: 250, kcal: 260, protein_g: 11, carbs_g: 38, fat_g: 7 },
  { name: 'Whey protein shake (water)', serving: '1 scoop', grams: 300, kcal: 120, protein_g: 24, carbs_g: 3, fat_g: 1.5 },
  { name: 'Pasta in tomato sauce', serving: '1 plate', grams: 250, kcal: 380, protein_g: 12, carbs_g: 65, fat_g: 8 },
  { name: 'Pizza slice (cheese)', serving: '1 slice', grams: 110, kcal: 290, protein_g: 12, carbs_g: 34, fat_g: 11 },
  { name: 'Burger (chicken)', serving: '1', grams: 200, kcal: 450, protein_g: 25, carbs_g: 42, fat_g: 20 },
];

/** Case-insensitive search: name starts with the query first, then contains it. */
export function searchFoods(query: string, limit = 8) {
  const q = query.trim().toLowerCase();
  if (!q) return FOODS.slice(0, limit);
  const starts = FOODS.filter((f) => f.name.toLowerCase().startsWith(q));
  const contains = FOODS.filter((f) => !f.name.toLowerCase().startsWith(q) && f.name.toLowerCase().includes(q));
  return [...starts, ...contains].slice(0, limit);
}

// ---------- logged meals (rows from the meals table) ----------

export type MealRow = { id: string; label: MealLabel; eaten_at: string; meal_items: (Macros & { name: string })[] };

/** numeric columns can arrive as strings; Number() keeps the sums honest. */
export function mealMacros(m: MealRow): Macros {
  return m.meal_items.reduce((t, i) => addMacros(t, {
    kcal: Number(i.kcal), protein_g: Number(i.protein_g ?? 0), carbs_g: Number(i.carbs_g ?? 0), fat_g: Number(i.fat_g ?? 0),
  }), ZERO);
}
export const sumMeals = (ms: MealRow[]) => ms.map(mealMacros).reduce(addMacros, ZERO);

/** kcal per local day for the given dates (missing days are 0). */
export function kcalByDay(ms: MealRow[], days: string[]): number[] {
  const by: Record<string, number> = {};
  for (const m of ms) {
    const d = localToday(new Date(m.eaten_at));
    by[d] = (by[d] ?? 0) + mealMacros(m).kcal;
  }
  return days.map((d) => by[d] ?? 0);
}

