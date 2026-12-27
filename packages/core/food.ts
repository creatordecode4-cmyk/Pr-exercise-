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
  { name: 'Missi roti', serving: '1 medium', grams: 60, kcal: 170, protein_g: 6, carbs_g: 26, fat_g: 5 },
  { name: 'Bajra roti', serving: '1 medium', grams: 60, kcal: 150, protein_g: 4, carbs_g: 29, fat_g: 2 },
  { name: 'Jowar roti', serving: '1 medium', grams: 60, kcal: 145, protein_g: 4, carbs_g: 30, fat_g: 1.5 },
  { name: 'Makki roti', serving: '1 medium', grams: 70, kcal: 180, protein_g: 4, carbs_g: 35, fat_g: 3 },
  { name: 'Naan (plain)', serving: '1', grams: 90, kcal: 260, protein_g: 8, carbs_g: 46, fat_g: 5 },
  { name: 'Butter naan', serving: '1', grams: 100, kcal: 310, protein_g: 8, carbs_g: 46, fat_g: 10 },
  { name: 'Tandoori roti', serving: '1', grams: 60, kcal: 160, protein_g: 5, carbs_g: 32, fat_g: 1.5 },
  { name: 'Kulcha', serving: '1', grams: 90, kcal: 270, protein_g: 7, carbs_g: 46, fat_g: 6 },
  { name: 'Puri', serving: '1', grams: 25, kcal: 100, protein_g: 1.5, carbs_g: 11, fat_g: 5.5 },
  { name: 'Bhatura', serving: '1', grams: 80, kcal: 290, protein_g: 6, carbs_g: 38, fat_g: 13 },
  { name: 'Paneer paratha', serving: '1', grams: 140, kcal: 370, protein_g: 13, carbs_g: 42, fat_g: 17 },
  { name: 'Gobi paratha', serving: '1', grams: 130, kcal: 300, protein_g: 7, carbs_g: 42, fat_g: 12 },
  { name: 'Methi thepla', serving: '1', grams: 45, kcal: 140, protein_g: 3.5, carbs_g: 19, fat_g: 5.5 },
  { name: 'Brown rice (cooked)', serving: '1 cup', grams: 160, kcal: 190, protein_g: 4, carbs_g: 40, fat_g: 1.5 },
  { name: 'Curd rice', serving: '1 bowl', grams: 200, kcal: 230, protein_g: 7, carbs_g: 36, fat_g: 6 },
  { name: 'Lemon rice', serving: '1 cup', grams: 160, kcal: 270, protein_g: 5, carbs_g: 44, fat_g: 8 },
  { name: 'Khichdi (dal and rice)', serving: '1 bowl', grams: 250, kcal: 290, protein_g: 10, carbs_g: 48, fat_g: 6 },
  { name: 'Veg pulao', serving: '1 plate', grams: 220, kcal: 330, protein_g: 7, carbs_g: 54, fat_g: 9 },
  { name: 'Egg biryani', serving: '1 plate', grams: 300, kcal: 470, protein_g: 17, carbs_g: 60, fat_g: 17 },
  { name: 'Mutton biryani', serving: '1 plate', grams: 300, kcal: 560, protein_g: 25, carbs_g: 58, fat_g: 25 },
  { name: 'Dal tadka', serving: '1 katori', grams: 150, kcal: 190, protein_g: 9, carbs_g: 23, fat_g: 7 },
  { name: 'Chana dal', serving: '1 katori', grams: 150, kcal: 200, protein_g: 10, carbs_g: 27, fat_g: 6 },
  { name: 'Masoor dal', serving: '1 katori', grams: 150, kcal: 170, protein_g: 10, carbs_g: 23, fat_g: 4 },
  { name: 'Kadhi pakora', serving: '1 katori', grams: 180, kcal: 210, protein_g: 7, carbs_g: 18, fat_g: 12 },
  { name: 'Lobia (black-eyed peas)', serving: '1 katori', grams: 150, kcal: 180, protein_g: 9, carbs_g: 26, fat_g: 4 },
  { name: 'Sprouts salad (moong)', serving: '1 katori', grams: 100, kcal: 100, protein_g: 7, carbs_g: 17, fat_g: 0.5 },
  { name: 'Soya chunks curry', serving: '1 katori', grams: 150, kcal: 190, protein_g: 18, carbs_g: 14, fat_g: 7 },
  { name: 'Bhindi sabzi', serving: '1 katori', grams: 120, kcal: 130, protein_g: 3, carbs_g: 11, fat_g: 8 },
  { name: 'Baingan bharta', serving: '1 katori', grams: 150, kcal: 140, protein_g: 3, carbs_g: 13, fat_g: 9 },
  { name: 'Aloo matar', serving: '1 katori', grams: 150, kcal: 170, protein_g: 5, carbs_g: 22, fat_g: 7 },
  { name: 'Aloo sabzi (dry)', serving: '1 katori', grams: 120, kcal: 170, protein_g: 3, carbs_g: 24, fat_g: 7 },
  { name: 'Lauki sabzi', serving: '1 katori', grams: 150, kcal: 90, protein_g: 2, carbs_g: 9, fat_g: 5 },
  { name: 'Matar paneer', serving: '1 katori', grams: 150, kcal: 270, protein_g: 12, carbs_g: 14, fat_g: 18 },
  { name: 'Kadai paneer', serving: '1 katori', grams: 150, kcal: 300, protein_g: 14, carbs_g: 10, fat_g: 23 },
  { name: 'Shahi paneer', serving: '1 katori', grams: 150, kcal: 330, protein_g: 12, carbs_g: 12, fat_g: 26 },
  { name: 'Paneer bhurji', serving: '1 katori', grams: 120, kcal: 280, protein_g: 16, carbs_g: 6, fat_g: 21 },
  { name: 'Paneer tikka', serving: '6 pieces', grams: 150, kcal: 310, protein_g: 20, carbs_g: 8, fat_g: 22 },
  { name: 'Butter chicken', serving: '1 katori', grams: 150, kcal: 320, protein_g: 20, carbs_g: 9, fat_g: 23 },
  { name: 'Tandoori chicken', serving: '1 leg piece', grams: 150, kcal: 260, protein_g: 32, carbs_g: 4, fat_g: 13 },
  { name: 'Chicken tikka', serving: '6 pieces', grams: 150, kcal: 240, protein_g: 34, carbs_g: 5, fat_g: 9 },
  { name: 'Mutton curry', serving: '1 katori', grams: 150, kcal: 300, protein_g: 22, carbs_g: 6, fat_g: 21 },
  { name: 'Fish curry', serving: '1 katori', grams: 150, kcal: 220, protein_g: 21, carbs_g: 6, fat_g: 12 },
  { name: 'Fried fish', serving: '1 piece', grams: 100, kcal: 230, protein_g: 19, carbs_g: 8, fat_g: 14 },
  { name: 'Egg curry (2 eggs)', serving: '1 katori', grams: 180, kcal: 260, protein_g: 14, carbs_g: 8, fat_g: 19 },
  { name: 'Egg bhurji (2 eggs)', serving: '1 plate', grams: 120, kcal: 220, protein_g: 13, carbs_g: 4, fat_g: 17 },
  { name: 'Medu vada', serving: '1', grams: 50, kcal: 150, protein_g: 4, carbs_g: 15, fat_g: 8 },
  { name: 'Uttapam', serving: '1', grams: 150, kcal: 250, protein_g: 6, carbs_g: 38, fat_g: 8 },
  { name: 'Rava dosa', serving: '1', grams: 120, kcal: 250, protein_g: 5, carbs_g: 34, fat_g: 10 },
  { name: 'Rasam', serving: '1 katori', grams: 150, kcal: 50, protein_g: 2, carbs_g: 8, fat_g: 1.5 },
  { name: 'Besan chilla', serving: '1', grams: 80, kcal: 170, protein_g: 8, carbs_g: 19, fat_g: 7 },
  { name: 'Moong dal chilla', serving: '1', grams: 80, kcal: 150, protein_g: 8, carbs_g: 20, fat_g: 4 },
  { name: 'Dhokla', serving: '3 pieces', grams: 100, kcal: 160, protein_g: 6, carbs_g: 24, fat_g: 4.5 },
  { name: 'Sabudana khichdi', serving: '1 plate', grams: 150, kcal: 340, protein_g: 4, carbs_g: 52, fat_g: 13 },
  { name: 'Daliya (salted)', serving: '1 bowl', grams: 200, kcal: 190, protein_g: 6, carbs_g: 34, fat_g: 4 },
  { name: 'Pav bhaji', serving: '1 plate (2 pav)', grams: 350, kcal: 520, protein_g: 13, carbs_g: 72, fat_g: 20 },
  { name: 'Vada pav', serving: '1', grams: 130, kcal: 300, protein_g: 7, carbs_g: 42, fat_g: 12 },
  { name: 'Chole bhature', serving: '1 plate (2 bhature)', grams: 350, kcal: 810, protein_g: 22, carbs_g: 106, fat_g: 34 },
  { name: 'Pani puri', serving: '6 pieces', grams: 150, kcal: 230, protein_g: 4, carbs_g: 36, fat_g: 8 },
  { name: 'Bhel puri', serving: '1 plate', grams: 150, kcal: 260, protein_g: 6, carbs_g: 42, fat_g: 8 },
  { name: 'Aloo tikki', serving: '1', grams: 80, kcal: 160, protein_g: 3, carbs_g: 22, fat_g: 7 },
  { name: 'Onion pakora', serving: '5 pieces', grams: 80, kcal: 250, protein_g: 6, carbs_g: 22, fat_g: 15 },
  { name: 'Kachori', serving: '1', grams: 60, kcal: 230, protein_g: 4, carbs_g: 24, fat_g: 13 },
  { name: 'Momos (veg, steamed)', serving: '6 pieces', grams: 150, kcal: 210, protein_g: 6, carbs_g: 38, fat_g: 4 },
  { name: 'Roasted chana', serving: '1 handful', grams: 30, kcal: 110, protein_g: 6, carbs_g: 18, fat_g: 2 },
  { name: 'Roasted makhana', serving: '1 bowl', grams: 25, kcal: 100, protein_g: 2.5, carbs_g: 19, fat_g: 1.5 },
  { name: 'Peanuts (roasted)', serving: '1 handful', grams: 30, kcal: 175, protein_g: 7, carbs_g: 5, fat_g: 15 },
  { name: 'Almonds', serving: '10', grams: 12, kcal: 70, protein_g: 2.5, carbs_g: 2.5, fat_g: 6 },
  { name: 'Mixed fruit bowl', serving: '1 bowl', grams: 150, kcal: 90, protein_g: 1, carbs_g: 22, fat_g: 0.5 },
  { name: 'Papaya', serving: '1 bowl', grams: 150, kcal: 60, protein_g: 1, carbs_g: 15, fat_g: 0.5 },
  { name: 'Mango', serving: '1 medium', grams: 200, kcal: 130, protein_g: 1.5, carbs_g: 32, fat_g: 1 },
  { name: 'Guava', serving: '1 medium', grams: 100, kcal: 68, protein_g: 2.5, carbs_g: 14, fat_g: 1 },
  { name: 'Orange', serving: '1 medium', grams: 130, kcal: 60, protein_g: 1, carbs_g: 15, fat_g: 0.2 },
  { name: 'Milk (full cream)', serving: '1 glass', grams: 250, kcal: 160, protein_g: 8, carbs_g: 12, fat_g: 9 },
  { name: 'Milk (toned)', serving: '1 glass', grams: 250, kcal: 145, protein_g: 8, carbs_g: 12, fat_g: 7.5 },
  { name: 'Buttermilk / chaas', serving: '1 glass', grams: 250, kcal: 50, protein_g: 2.5, carbs_g: 5, fat_g: 2 },
  { name: 'Lassi (sweet)', serving: '1 glass', grams: 250, kcal: 220, protein_g: 7, carbs_g: 34, fat_g: 6 },
  { name: 'Filter coffee (milk, sugar)', serving: '1 cup', grams: 150, kcal: 90, protein_g: 3, carbs_g: 13, fat_g: 3 },
  { name: 'Cucumber raita', serving: '1 katori', grams: 150, kcal: 80, protein_g: 4, carbs_g: 7, fat_g: 4 },
  { name: 'Green chutney', serving: '2 tbsp', grams: 30, kcal: 15, protein_g: 0.5, carbs_g: 2, fat_g: 0.5 },
  { name: 'Papad (roasted)', serving: '1', grams: 10, kcal: 35, protein_g: 2, carbs_g: 6, fat_g: 0.3 },
  { name: 'Ghee', serving: '1 tsp', grams: 5, kcal: 45, protein_g: 0, carbs_g: 0, fat_g: 5 },
  { name: 'Gulab jamun', serving: '1', grams: 45, kcal: 150, protein_g: 2, carbs_g: 24, fat_g: 5.5 },
  { name: 'Jalebi', serving: '2 pieces', grams: 50, kcal: 190, protein_g: 1.5, carbs_g: 34, fat_g: 6 },
  { name: 'Rasgulla', serving: '1', grams: 45, kcal: 110, protein_g: 2, carbs_g: 24, fat_g: 0.8 },
  { name: 'Kheer', serving: '1 katori', grams: 150, kcal: 230, protein_g: 6, carbs_g: 36, fat_g: 7 },
  { name: 'Gajar halwa', serving: '1 katori', grams: 100, kcal: 270, protein_g: 5, carbs_g: 33, fat_g: 13 },
  { name: 'Suji halwa', serving: '1 katori', grams: 100, kcal: 300, protein_g: 3, carbs_g: 40, fat_g: 14 },
  { name: 'Besan ladoo', serving: '1', grams: 35, kcal: 170, protein_g: 3, carbs_g: 18, fat_g: 10 },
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

/** Case-insensitive search: every typed word must be in the name; names that start with the query come first. Works offline. */
export function searchFoods(query: string, limit = 8) {
  const q = query.trim().toLowerCase();
  if (!q) return FOODS.slice(0, limit);
  const words = q.split(/\s+/);
  const hits = FOODS.filter((f) => words.every((w) => f.name.toLowerCase().includes(w)));
  const starts = (f: { name: string }) => f.name.toLowerCase().startsWith(q);
  return [...hits.filter(starts), ...hits.filter((f) => !starts(f))].slice(0, limit);
}

/** What to tell the user when a photo scan failed. A missing function or AI key means "not set up", never "try again". */
export const SCAN_NOT_SET_UP = 'Photo scan is not set up on the server yet. No food was read from this photo. Add it by hand below.';
export const SCAN_FALLBACK = 'We could not read this meal right now. Add the items by hand below.';
export function scanMessage(status: number | null, body: unknown): string {
  const b = (body && typeof body === 'object' ? body : {}) as { ok?: unknown; reason?: unknown; message?: unknown; code?: unknown };
  if (b.ok === false && typeof b.reason === 'string' && typeof b.message === 'string') return b.message; // our own function's words
  return status === 404 || b.code === 'BOOT_ERROR' || b.code === 'NOT_FOUND' ? SCAN_NOT_SET_UP : SCAN_FALLBACK;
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

export type FoodHistoryDay = { date: string; meals: MealRow[]; totals: Macros };
/** Meals grouped by the phone's local day, newest day first; inside a day, oldest meal first. */
export function mealsByDay(ms: readonly MealRow[]): FoodHistoryDay[] {
  const by = new Map<string, MealRow[]>();
  for (const m of [...ms].sort((a, b) => Date.parse(a.eaten_at) - Date.parse(b.eaten_at))) {
    const d = localToday(new Date(m.eaten_at));
    by.set(d, [...(by.get(d) ?? []), m]);
  }
  return [...by].sort(([a], [b]) => (a < b ? 1 : -1)).map(([date, meals]) => ({ date, meals, totals: sumMeals(meals) }));
}

/** A logged line opened for editing: its saved numbers are portion 1. `key` is the row's id, so the save knows which row it is. */
export const itemFromRow = (r: Macros & { id: string; name: string; grams: number | null }): MealItem => ({
  key: r.id, name: r.name, grams: Number(r.grams ?? 0), confidence: null, portion: 1,
  kcal: Number(r.kcal), protein_g: Number(r.protein_g ?? 0), carbs_g: Number(r.carbs_g ?? 0), fat_g: Number(r.fat_g ?? 0),
});

/** What an edit must write: changed rows (with their id), new rows, and the ids that were removed. */
export function mealEdits(items: MealItem[], savedIds: readonly string[]) {
  const rows = toLogRows(items);
  const all = items.map((it, i) => ({ key: it.key, row: rows[i] }));
  return {
    update: all.filter((x) => savedIds.includes(x.key)).map((x) => ({ id: x.key, ...x.row })),
    insert: all.filter((x) => !savedIds.includes(x.key)).map((x) => x.row),
    remove: savedIds.filter((id) => !items.some((it) => it.key === id)),
  };
}
