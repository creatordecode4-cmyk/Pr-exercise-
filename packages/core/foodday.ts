// Today's food as one list: what the server has, plus taps on + that it has not confirmed yet. Pure: the phone keeps one
// FoodDay in memory (apps/mobile/src/lib/food.ts) and sends the writes.
import { localToday } from './dates.ts';
import { addMacros, FOODS, ZERO, type Food, type Macros, type MealLabel, type MealRow } from './food.ts';

/** The database wants a meal label. The phone app always sends this one and never shows it. */
export const FOOD_LABEL: MealLabel = 'snack';

/** One tap on +. `meal` null = the server has not said yes yet. */
export type FoodAdd = { key: number; food: Food; at: string; meal: string | null; savedAt: number };
export type FoodDay = {
  /** null = not loaded yet. */
  meals: MealRow[] | null;
  adds: FoodAdd[];
  /** Meal and row ids the server confirmed as deleted: a slower, older load must not bring them back. */
  gone: string[];
  /** Taps the server did not confirm: not counted, offered again. */
  failed: Food[];
  /** The newest tap, for Undo. */
  last: { key: number; name: string; meal: string | null } | null;
};
export const EMPTY_FOOD_DAY: FoodDay = { meals: null, adds: [], gone: [], failed: [], last: null };

/** + tapped: counted at once, marked as saving. */
export const tapAdd = (s: FoodDay, key: number, food: Food, at: Date): FoodDay => ({
  ...s, adds: [...s.adds, { key, food, at: at.toISOString(), meal: null, savedAt: 0 }],
  failed: s.failed.filter((f) => f.name !== food.name), last: { key, name: food.name, meal: null },
});

/** The server returned the meal id. `now` is a counter that also stamps loads (see `loaded`). */
export const addSaved = (s: FoodDay, key: number, meal: string, now: number): FoodDay => ({
  ...s, adds: s.adds.map((a) => (a.key === key ? { ...a, meal, savedAt: now } : a)),
  last: s.last?.key === key ? { ...s.last, meal } : s.last,
});

/** The server did not confirm: out of the list and the total. */
export const addFailed = (s: FoodDay, key: number): FoodDay => {
  const a = s.adds.find((x) => x.key === key);
  return a ? { ...s, adds: s.adds.filter((x) => x !== a), failed: [...s.failed, a.food], last: s.last?.key === key ? null : s.last } : s;
};

/** A fresh load. It knows every add saved before it started (`started`); later ones stay until the next load. */
export const loaded = (s: FoodDay, meals: MealRow[], started: number): FoodDay =>
  ({ ...s, meals, adds: s.adds.filter((a) => a.meal === null || a.savedAt > started) });

export type Removal = { meals: string[]; items: string[] };
export const removed = (s: FoodDay, r: Removal): FoodDay => ({
  ...s, gone: [...s.gone, ...r.meals, ...r.items], adds: s.adds.filter((a) => a.meal === null || !r.meals.includes(a.meal)),
  last: s.last?.meal && r.meals.includes(s.last.meal) ? null : s.last,
});

export type FoodLine = { name: string; quantity: number; kcal: number; protein_g: number; /** Not confirmed yet. */ saving: boolean; /** What deleting this line deletes. */ remove: Removal };

/** The list and total for one local date: another day's food is never in it, so a new day starts at 0. Same food = one line. */
export function foodOn(s: FoodDay, date: string): { lines: FoodLine[]; totals: Macros } {
  const on = (at: string) => localToday(new Date(at)) === date;
  const known = new Set((s.meals ?? []).map((m) => m.id));
  type Row = Macros & { name: string; grams: number; meal: string | null; item: string; whole: boolean; at: string };
  const rows: Row[] = [];
  for (const m of s.meals ?? []) {
    if (!on(m.eaten_at) || s.gone.includes(m.id)) continue;
    for (const i of m.meal_items) {
      const item = i.id ?? '';
      if (s.gone.includes(item)) continue;
      // Numeric columns can arrive as strings.
      rows.push({ name: i.name, grams: Number(i.grams ?? 0), kcal: Number(i.kcal), protein_g: Number(i.protein_g ?? 0), carbs_g: Number(i.carbs_g ?? 0), fat_g: Number(i.fat_g ?? 0), meal: m.id, item, whole: false, at: m.eaten_at });
    }
  }
  for (const a of s.adds) if (on(a.at) && !(a.meal && known.has(a.meal))) rows.push({ ...a.food, meal: a.meal, item: '', whole: true, at: a.at });

  const byName = new Map<string, Row[]>();
  for (const r of rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  const lines = [...byName].map(([name, own]): FoodLine => {
    const t = own.reduce<Macros>(addMacros, ZERO);
    // A meal whose every row is in this line goes as a whole; from a bigger meal only these rows go.
    const mealIds = [...new Set(own.flatMap((r) => (r.meal ? [r.meal] : [])))];
    const meals = mealIds.filter((id) => own.some((r) => r.meal === id && r.whole) || rows.every((r) => r.meal !== id || r.name === name));
    return {
      name, quantity: quantity(name, own), kcal: t.kcal, protein_g: t.protein_g, saving: own.some((r) => r.meal === null),
      remove: { meals, items: own.filter((r) => r.meal && !meals.includes(r.meal)).map((r) => r.item) },
    };
  });
  return { lines, totals: rows.reduce<Macros>(addMacros, ZERO) };
}

/** Servings of a food from our list, by weight (an older entry may be 1.5 servings); anything else: how many times it was added. */
function quantity(name: string, rows: { grams: number }[]): number {
  const f = FOODS.find((x) => x.name === name);
  const grams = rows.reduce((t, r) => t + r.grams, 0);
  return f && grams > 0 ? Math.max(0.1, Math.round((grams / f.grams) * 10) / 10) : rows.length;
}
