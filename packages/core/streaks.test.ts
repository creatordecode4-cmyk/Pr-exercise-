import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, badges, monthGrid, perWeek } from './streaks.ts';

test('badges: unlocked by best, toGo counts from current', () => {
  const b = badges(2, 8);
  assert.deepEqual(b.map((x) => x.unlocked), [true, true, false, false, false, false]);
  assert.equal(b[2].toGo, 12); // 14 - 2
  assert.equal(b[0].toGo, 0);
  assert.ok(badges(0, 0).every((x) => !x.unlocked));
});

test('monthGrid: Monday-first rows, statuses, planned and future', () => {
  // Dec 2026 starts on a Tuesday.
  const g = monthGrid('2026-12', '2026-12-10', [{ date: '2026-12-08', status: 'done' }, { date: '2026-12-09', status: 'missed' }],
    [{ date: '2026-12-12', kind: 'train', tasks: [] }]);
  assert.equal(g[0][0], null);
  assert.equal(g[0][1]?.date, '2026-12-01');
  assert.ok(g.every((r) => r.length === 7));
  const flat = g.flat().filter(Boolean);
  assert.equal(flat.length, 31);
  const st = (d: string) => flat.find((c) => c!.date === d)!.status;
  assert.equal(st('2026-12-01'), 'none');
  assert.equal(st('2026-12-08'), 'done');
  assert.equal(st('2026-12-09'), 'missed');
  assert.equal(st('2026-12-12'), 'planned');
  assert.equal(st('2026-12-13'), 'future');
});

test('addMonths crosses years', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
});

test('perWeek: n weeks ending this week, old rows ignored', () => {
  const rows = [{ date: '2026-12-08', v: 10 }, { date: '2026-12-10', v: 5 }, { date: '2026-11-30', v: 3 }, { date: '2025-01-01', v: 99 }];
  const w = perWeek(rows, (r) => r.v, '2026-12-10', 3);
  assert.deepEqual(w, [{ monday: '2026-11-23', total: 0 }, { monday: '2026-11-30', total: 3 }, { monday: '2026-12-07', total: 15 }]);
});
