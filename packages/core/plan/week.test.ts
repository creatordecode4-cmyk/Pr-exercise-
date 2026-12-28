import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from '../dates.ts';
import { planDay, practiceStreak } from './levels.ts';
import { doneOn, missedWorkout, nextWorkout, scheduledDay, workoutDate } from './week.ts';

// Monday 2026-12-21 ... Sunday 2026-12-27.
const MON = '2026-12-21';
const day = (n: number) => addDays(MON, n);

test('each weekday: Mon chest + biceps, Tue back + shoulders, Wed legs + core, Thu to Sun rest; the same every week', () => {
  const want = ['Chest & biceps', 'Back & shoulders', 'Legs & core', null, null, null, null];
  for (let i = 0; i < 28; i++) {
    const no = scheduledDay(day(i));
    assert.equal(no && planDay('beginner', no).title, want[i % 7], day(i));
  }
  assert.equal(scheduledDay('2026-12-27'), null, 'the reported bug: Sunday showed Chest');
});

test('next workout day, from each weekday and over New Year', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((i) => nextWorkout(day(i)).name), ['Tuesday', 'Wednesday', 'Monday', 'Monday', 'Monday', 'Monday', 'Monday']);
  assert.deepEqual(nextWorkout('2026-12-31'), { date: '2027-01-04', day: 1, name: 'Monday' });
});

test('streak: rest days and the weekend never break it; a missed workout week does', () => {
  const week = [day(0), day(1), day(2)];
  for (let i = 2; i <= 7; i++) assert.equal(practiceStreak(week, day(i)), 3, `still 3 on ${day(i)}`);
  assert.equal(practiceStreak([...week, day(7)], day(7)), 4, 'Wednesday -> next Monday goes on');
  assert.equal(practiceStreak([...week, day(7), day(8), day(9)], day(13)), 6, 'two full weeks');
  assert.equal(practiceStreak(week, day(8)), 0, 'Monday missed: over on Tuesday');
  assert.equal(practiceStreak([day(1), day(7)], day(7)), 1, 'Wednesday missed, 6 days apart: starts again');
  assert.equal(practiceStreak([day(0), day(2)], day(2)), 2, 'one missed day inside the old 3-day limit is still forgiven');
  assert.equal(missedWorkout(day(2), day(7)), false);
  assert.equal(missedWorkout(day(1), day(3)), true);
});

test('done for today: only today\'s own workout counts', () => {
  const at = (date: string, h: number) => new Date(`${date}T${String(h).padStart(2, '0')}:10:00`).toISOString(); // local time
  assert.equal(doneOn(day(0), [{ at: at(day(0), 8), day: 1 }]), true);
  assert.equal(doneOn(day(1), [{ at: at(day(0), 8), day: 1 }]), false, 'yesterday');
  assert.equal(doneOn(day(1), [{ at: at(day(1), 0), day: 1 }]), false, 'Monday finished after midnight is not Tuesday\'s');
  assert.equal(doneOn(day(6), [{ at: at(day(6), 8), day: 1 }]), false, 'nothing to do on a rest day');
});

test('a workout going at midnight keeps its day until 3 am, then the new day shows', () => {
  const t = (date: string, h: number) => new Date(`${date}T${String(h).padStart(2, '0')}:05:00`);
  assert.equal(workoutDate(day(0), true, t(day(1), 0)), day(0));
  assert.equal(workoutDate(day(0), true, t(day(1), 3)), day(1));
  assert.equal(workoutDate(day(0), false, t(day(1), 0)), day(1), 'nothing ticked');
  assert.equal(workoutDate(day(0), true, t(day(3), 1)), day(3), 'days later');
});
