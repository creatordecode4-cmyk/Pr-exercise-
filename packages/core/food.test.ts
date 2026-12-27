import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FOODS, itemFromRow, kcalRange, mealEdits, mealsByDay, SCAN_FALLBACK, SCAN_NOT_SET_UP, scanMessage, mealLabelAt, mealTotals, newItem, roundGrams, roundKcal, searchFoods, stepPortion, toLogRows, withGrams,
} from './food.ts';
import { macroTargets } from './nutrition.ts';

const dal = newItem({ name: 'Dal tadka', grams: 150, kcal: 180, protein_g: 9, carbs_g: 22, fat_g: 6, confidence: 0.7 });
const roti = newItem({ name: 'Roti x2', grams: 76, kcal: 220, protein_g: 7, carbs_g: 44, fat_g: 2, confidence: 0.8 });

test('totals add up and follow every portion edit', () => {
  let items = [dal, roti];
  assert.deepEqual(mealTotals(items), { kcal: 400, protein_g: 16, carbs_g: 66, fat_g: 8 });
  items = [stepPortion(items[0], 1), items[1]]; // dal 1.25x
  assert.equal(mealTotals(items).kcal, 180 * 1.25 + 220);
  items = [items[0], stepPortion(stepPortion(items[1], -1), -1)]; // roti 0.5x
  assert.equal(mealTotals(items).kcal, 225 + 110);
  assert.equal(mealTotals(items).protein_g, 9 * 1.25 + 3.5);
  items = items.filter((i) => i.key !== dal.key); // delete dal
  assert.deepEqual(mealTotals(items), { kcal: 110, protein_g: 3.5, carbs_g: 22, fat_g: 1 });
  assert.deepEqual(mealTotals([]), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
});

test('portion steps clamp and snap to the grid', () => {
  let x = dal;
  for (let i = 0; i < 10; i++) x = stepPortion(x, -1);
  assert.equal(x.portion, 0.25);
  for (let i = 0; i < 40; i++) x = stepPortion(x, 1);
  assert.equal(x.portion, 5);
  const odd = withGrams(dal, 165); // 1.1x
  assert.equal(odd.portion, 1.1);
  assert.equal(stepPortion(odd, 1).portion, 1.25);
  assert.equal(stepPortion(odd, -1).portion, 1);
});

test('grams edit sets the portion; bad input is ignored', () => {
  assert.equal(withGrams(dal, 300).portion, 2);
  assert.equal(withGrams(dal, 0), dal);
  assert.equal(withGrams(dal, Number.NaN), dal);
  const noWeight = { ...dal, grams: 0 };
  assert.equal(withGrams(noWeight, 100), noWeight);
});

test('display rounding never claims precision', () => {
  assert.equal(roundKcal(434), 430);
  assert.equal(roundKcal(435), 440);
  assert.equal(roundGrams(2), 5);
  assert.equal(roundGrams(152), 150);
  assert.deepEqual(kcalRange(540), [430, 650]);
});

test('log rows use the chosen portion and the DB precision', () => {
  const rows = toLogRows([stepPortion(dal, 1)]);
  assert.deepEqual(rows[0], { name: 'Dal tadka', grams: 187.5, kcal: 225, protein_g: 11.3, carbs_g: 27.5, fat_g: 7.5 });
});

test('meal label from the hour', () => {
  assert.equal(mealLabelAt(8), 'breakfast');
  assert.equal(mealLabelAt(13), 'lunch');
  assert.equal(mealLabelAt(17), 'snack');
  assert.equal(mealLabelAt(21), 'dinner');
  assert.equal(mealLabelAt(2), 'dinner');
});

test('local food search', () => {
  assert.equal(searchFoods('roti')[0].name, 'Roti / chapati');
  assert.ok(searchFoods('DOSA').every((f) => f.name.toLowerCase().includes('dosa')));
  assert.ok(searchFoods('paneer').length >= 3);
  assert.deepEqual(searchFoods('zzz'), []);
  // Table sanity: macros never hold more energy than the kcal (with slack for rounding).
  for (const f of FOODS) assert.ok(f.protein_g * 4 + f.carbs_g * 4 + f.fat_g * 9 <= f.kcal * 1.15 + 10, f.name);
});

test('macro targets fill the kcal', () => {
  const m = macroTargets(2200, 140);
  assert.equal(m.fat_g, 68);
  assert.equal(m.carbs_g, Math.round((2200 - 560 - 612) / 4));
  assert.ok(Math.abs(m.protein_g * 4 + m.carbs_g * 4 + m.fat_g * 9 - 2200) < 10);
  assert.equal(macroTargets(1200, 300).carbs_g, 0); // never negative
});

test('logged meals: string numerics, null macros, per-day kcal', async () => {
  const { kcalByDay, sumMeals } = await import('./food.ts');
  const { localToday } = await import('./dates.ts');
  const at = (d: Date) => d.toISOString();
  const today = new Date(); today.setHours(13, 0, 0, 0);
  const yest = new Date(today); yest.setDate(yest.getDate() - 1);
  const item = (kcal: unknown, protein_g: unknown = 1) => ({ name: 'x', kcal, protein_g, carbs_g: null, fat_g: '2.5' }) as never;
  const meals = [
    { id: '1', label: 'lunch' as const, eaten_at: at(today), meal_items: [item('200.5'), item(100, null)] },
    { id: '2', label: 'snack' as const, eaten_at: at(today), meal_items: [item(50)] },
    { id: '3', label: 'dinner' as const, eaten_at: at(yest), meal_items: [item(700)] },
  ];
  assert.deepEqual(sumMeals(meals.slice(0, 2)), { kcal: 350.5, protein_g: 2, carbs_g: 0, fat_g: 7.5 });
  assert.deepEqual(kcalByDay(meals, [localToday(yest), localToday(today), '1999-01-01']), [700, 350.5, 0]);
});

test('the offline food list: over 60 Indian foods, complete, no doubles; search takes words in any order', () => {
  const western = /oats|whey|pasta|pizza|burger|apple|almonds|grilled chicken/i;
  assert.ok(FOODS.filter((f) => !western.test(f.name)).length >= 60);
  assert.equal(new Set(FOODS.map((f) => f.name)).size, FOODS.length);
  for (const f of FOODS) assert.ok(f.serving && f.grams > 0 && f.kcal > 0 && f.protein_g >= 0, f.name);
  for (const q of ['chole', 'poha', 'dosa', 'biryani', 'lassi', 'khichdi', 'chilla', 'bhindi', 'pav bhaji']) assert.ok(searchFoods(q).length, q);
  assert.equal(searchFoods('masala paneer')[0].name, 'Paneer butter masala');
  assert.equal(searchFoods('', FOODS.length).length, FOODS.length);
});

test('photo scan: a server that is not set up is said plainly', () => {
  assert.equal(scanMessage(404, { code: 'NOT_FOUND', message: 'Requested function was not found' }), SCAN_NOT_SET_UP);
  assert.equal(scanMessage(503, { code: 'BOOT_ERROR', message: 'Function failed to start' }), SCAN_NOT_SET_UP, 'no AI key on the server');
  assert.equal(scanMessage(429, { ok: false, reason: 'rate_limited', message: 'You have scanned a lot today.' }), 'You have scanned a lot today.');
  assert.equal(scanMessage(null, null), SCAN_FALLBACK);
  assert.equal(scanMessage(500, { message: 'stack trace' }), SCAN_FALLBACK, 'never raw server text');
});

test('history by local day, and an edit writes only what it must', () => {
  const m = (id: string, at: Date, kcal: number) => ({ id, label: 'lunch' as const, eaten_at: at.toISOString(), meal_items: [{ name: 'x', kcal, protein_g: 1, carbs_g: 0, fat_g: 0 }] });
  const days = mealsByDay([m('b', new Date(2026, 11, 26, 23, 50), 200), m('c', new Date(2026, 11, 27, 0, 10), 50), m('a', new Date(2026, 11, 26, 8), 100)]);
  assert.deepEqual(days.map((d) => [d.date, d.meals.map((x) => x.id).join(''), d.totals.kcal]), [['2026-12-27', 'c', 50], ['2026-12-26', 'ab', 300]]);
  const row = (id: string) => itemFromRow({ id, name: 'Dal', grams: 150, kcal: 170, protein_g: 9, carbs_g: 22, fat_g: 5 });
  const e = mealEdits([{ ...row('r1'), portion: 2 }, newItem(FOODS[0])], ['r1', 'r2']);
  assert.deepEqual([e.update.map((x) => [x.id, x.kcal]), e.insert.length, e.remove], [[['r1', 340]], 1, ['r2']]);
  assert.ok(!('id' in e.insert[0]));
});
