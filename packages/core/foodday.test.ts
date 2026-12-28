import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOODS, MEAL_LABELS, type MealRow } from './food.ts';
import { addFailed, addSaved, EMPTY_FOOD_DAY, FOOD_LABEL, foodOn, loaded, removed, tapAdd, type FoodDay } from './foodday.ts';

const DAY = '2026-12-28';
const at = (h: number, d = 28, m = 0) => new Date(2026, 11, d, h, m); // the phone's local time
const food = (name: string) => FOODS.find((f) => f.name === name)!;
const roti = food('Roti / chapati'), dal = food('Dal tadka');
const row = (id: string, f: { name: string; grams: number; kcal: number; protein_g: number }, x = 1) =>
  ({ id, name: f.name, grams: f.grams * x, kcal: f.kcal * x, protein_g: f.protein_g * x, carbs_g: 0, fat_g: 0 });
const meal = (id: string, when: Date, ...meal_items: MealRow['meal_items']): MealRow => ({ id, label: 'lunch', eaten_at: when.toISOString(), meal_items });
const start: FoodDay = { ...EMPTY_FOOD_DAY, meals: [] };
const view = (s: FoodDay, date = DAY) => { const t = foodOn(s, date); return { kcal: t.totals.kcal, protein: t.totals.protein_g, lines: t.lines.map((l) => [l.name, l.quantity, l.saving]) }; };

test('+ counts at once, but says saving until the server confirms', () => {
  const tapped = tapAdd(start, 1, roti, at(9));
  assert.deepEqual(view(tapped), { kcal: roti.kcal, protein: roti.protein_g, lines: [[roti.name, 1, true]] });
  assert.equal(tapped.last?.meal, null, 'no Undo yet');
  const ok = addSaved(tapped, 1, 'm1', 2);
  assert.deepEqual(view(ok).lines, [[roti.name, 1, false]]);
  assert.equal(ok.last?.meal, 'm1');
});

test('not confirmed: out of the list and the total, offered again', () => {
  const s = addFailed(tapAdd(addSaved(tapAdd(start, 1, roti, at(9)), 1, 'm1', 2), 3, dal, at(9)), 3);
  assert.deepEqual(view(s), { kcal: roti.kcal, protein: roti.protein_g, lines: [[roti.name, 1, false]] });
  assert.deepEqual([s.failed.map((f) => f.name), s.last], [[dal.name], null]);
  assert.deepEqual(tapAdd(s, 4, dal, at(9)).failed, [], 'trying again clears the note');
});

test('+ again on the same food raises its quantity; one line, deleted together', () => {
  let s = start;
  for (const k of [1, 2, 3]) s = addSaved(tapAdd(s, k, roti, at(9)), k, `m${k}`, k + 10);
  const [l] = foodOn(s, DAY).lines;
  assert.deepEqual([l.quantity, l.kcal, l.remove], [3, roti.kcal * 3, { meals: ['m1', 'm2', 'm3'], items: [] }]);
  assert.deepEqual(view(removed(s, l.remove)).lines, []);
  const undone = removed(s, { meals: ['m3'], items: [] });
  assert.deepEqual([view(undone).lines, undone.last], [[[roti.name, 2, false]], null], 'Undo takes one back');
});

test('the total starts at 0 each new day, by the phone date', () => {
  const s = { ...start, meals: [meal('y', at(23, 27, 59), row('r1', roti)), meal('t', at(0, 28, 1), row('r2', dal))] };
  assert.equal(view(s, '2026-12-27').kcal, roti.kcal);
  assert.equal(view(s, DAY).kcal, dal.kcal);
  assert.deepEqual(view(s, '2026-12-29'), { kcal: 0, protein: 0, lines: [] });
  assert.equal(view(tapAdd(start, 1, roti, at(23)), '2026-12-29').kcal, 0, 'a tap from last night too');
});

test('loads and taps in any order: nothing counted twice, nothing lost, nothing back from the dead', () => {
  const saved = addSaved(tapAdd(start, 1, roti, at(9)), 1, 'm1', 5);
  assert.equal(view(loaded(saved, [], 4)).kcal, roti.kcal, 'a load that started before the save');
  assert.equal(view(loaded(saved, [meal('m1', at(9), row('r1', roti))], 4)).kcal, roti.kcal, 'it did see the save');
  assert.equal(view(loaded(saved, [], 6)).kcal, 0, 'deleted on another phone');
  assert.equal(view(loaded(tapAdd(start, 1, roti, at(9)), [], 9)).kcal, roti.kcal, 'still saving');
  const gone = removed(saved, { meals: ['m1'], items: [] });
  assert.equal(view(loaded(gone, [meal('m1', at(9), row('r1', roti))], 4)).kcal, 0);
});

test('older and scanned meals: rows are grouped by food, and deleting one food leaves the rest of its meal', () => {
  const big = meal('big', at(8), row('r1', roti, 1.5), row('r2', dal), { id: 'r3', name: 'Thali rice', kcal: 200, protein_g: 4, carbs_g: 40, fat_g: 1, grams: 180 });
  const s = { ...start, meals: [big, meal('one', at(9), row('r4', roti))] };
  const lines = foodOn(s, DAY).lines;
  assert.deepEqual(lines.map((l) => [l.name, l.quantity]), [[roti.name, 2.5], [dal.name, 1], ['Thali rice', 1]]);
  assert.deepEqual(lines[0].remove, { meals: ['one'], items: ['r1'] });
  const text = { ...big, meal_items: [{ ...row('r9', roti), kcal: '110' as unknown as number }] };
  assert.equal(foodOn({ ...start, meals: [text] }, DAY).totals.kcal, 110, 'numbers that arrive as text');
});

test('one fixed label the database accepts', () => assert.ok(MEAL_LABELS.includes(FOOD_LABEL)));
