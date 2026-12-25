import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  initialState, weekPlan, adapt, verdict, advanceStage, milestones, stageProgress, testDue,
  PACES, MAX_RAISE, RETEST_EVERY, MAX_MISSED_CUTS, LOAD_FROM_PR, PR_CEILING, STAGES,
  type PlanState, type WeekResult, type Pace,
} from './plan.ts';
import { streak, streakRuns, weekStrip, dayStatuses, weekResult, personalRecords, rollover, journeyStats, type PlannedDay, type SetLog } from './journey.ts';
import { dailyTargets, mifflin } from './nutrition.ts';
import { addDays, weekStart, weekday } from './dates.ts';
import { LEVELS } from './profile.ts';
import { findExercise, isPickable } from './catalog.ts';

const easy: WeekResult = { completion: 1, form: 0.9, activeDays: 4, paused: false, tested: false };
const hard: WeekResult = { completion: 0.6, form: 0.7, activeDays: 3, paused: false, tested: false };
const missed: WeekResult = { completion: 0, form: null, activeDays: 0, paused: false, tested: false };
const paused: WeekResult = { completion: 0, form: null, activeDays: 0, paused: true, tested: false };
const calibrated = (): PlanState => ({ ...initialState({ level: 'beginner', equipment: [] }), baselineDone: true });

// ---------- dates ----------

test('dates: Monday weeks, day maths across months', () => {
  assert.equal(weekStart('2026-12-10'), '2026-12-07'); // a Thursday
  assert.equal(weekday('2026-12-07'), 0);
  assert.equal(weekday('2026-12-13'), 6);
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
});

// ---------- weekly plan ----------

test('plan: every combination has rest days, no negative or zero targets, and no calendar', () => {
  for (const level of LEVELS) for (const pace of PACES) for (const equipment of [[], ['pullup_bar']] as const) {
    const s = { ...initialState({ level, equipment }), baselineDone: true };
    const p = weekPlan(s, { level, pace, equipment });
    const weekdays = p.days.map((d) => d.weekday);
    assert.ok(7 - weekdays.length >= 2, `${level}/${pace}: at least 2 rest days`);
    assert.equal(new Set(weekdays).size, weekdays.length, 'one session per day');
    assert.ok(weekdays.every((w) => w >= 0 && w <= 6));
    for (const t of p.days.flatMap((d) => d.tasks)) {
      assert.ok(Number.isInteger(t.target) && t.target > 0 && t.sets > 0, `${t.exerciseId} target ${t.target}`);
      if (!equipment.length) assert.notEqual(t.exerciseId, 'pullup', 'no pull-ups without a bar');
    }
  }
});

test('plan: never suggests an exercise hidden from the picker (test and train weeks, every combination)', () => {
  for (const level of LEVELS) for (const pace of PACES) for (const equipment of [[], ['pullup_bar']] as const) {
    for (const baselineDone of [false, true]) {
      const s = { ...initialState({ level, equipment }), baselineDone };
      for (const t of weekPlan(s, { level, pace, equipment }).days.flatMap((d) => d.tasks)) {
        const e = findExercise(t.exerciseId);
        assert.ok(e, `${t.exerciseId} is in the catalog`);
        assert.ok(isPickable(e), `${level}/${pace}: ${t.exerciseId} is pickable`);
      }
    }
  }
});

test('plan: first week starts with the baseline test; then a PR test every 3 ACTIVE weeks', () => {
  const s0 = initialState({ level: 'beginner', equipment: [] });
  assert.equal(weekPlan(s0, { level: 'beginner', pace: 'steady', equipment: [] }).days[0].kind, 'test');
  let s = adapt(s0, { ...easy, tested: true }, 'steady', { pushup: 10, squat: 20, plank: 40 });
  const kinds: string[] = [];
  for (let w = 0; w < 7; w++) {
    const p = weekPlan(s, { level: 'beginner', pace: 'steady', equipment: [] });
    kinds.push(p.days[0].kind);
    const isTest = p.days[0].kind === 'test';
    s = adapt(s, w === 1 ? paused : { ...easy, tested: isTest }, 'steady', {}); // week 2 paused: doesn't count
  }
  assert.deepEqual(kinds, ['train', 'train', 'train', 'train', 'test', 'train', 'train']);
  assert.equal(RETEST_EVERY, 3);
});

test('plan: made mid-week it skips past days and puts the test first; late in the week = one session today', () => {
  const s0 = initialState({ level: 'beginner', equipment: [] });
  const thu = weekPlan(s0, { level: 'beginner', pace: 'steady', equipment: [] }, { from: 3 });
  assert.deepEqual(thu.days.map((x) => [x.weekday, x.kind]), [[3, 'test'], [4, 'train']]);
  const sun = weekPlan(s0, { level: 'beginner', pace: 'steady', equipment: [] }, { from: 6 });
  assert.deepEqual(sun.days.map((x) => [x.weekday, x.kind]), [[6, 'test']]);
  const noTest = weekPlan(s0, { level: 'beginner', pace: 'fast', equipment: [] }, { from: 4, test: false });
  assert.ok(noTest.days.every((x) => x.kind === 'train'), 'pace change mid-week: no second test');
});

// ---------- adaptation ----------

test('adapt: an easy week raises load, never by more than the cap', () => {
  for (const pace of PACES as readonly Pace[]) {
    const s = calibrated();
    const n = adapt(s, easy, pace, {});
    for (const [id, v] of Object.entries(s.loads)) {
      assert.ok(n.loads[id] > v, `${pace} ${id} goes up`);
      assert.ok(n.loads[id] <= v * (1 + MAX_RAISE) + 1e-9, `${pace} ${id} capped at +10%`);
    }
  }
});

test('adapt: cap holds over many easy weeks and rounding never jumps more than the cap allows', () => {
  let s = calibrated();
  for (let w = 0; w < 20; w++) {
    const n = adapt(s, easy, 'fast', {});
    for (const id of Object.keys(s.loads)) assert.ok(n.loads[id] <= s.loads[id] * 1.1 + 1e-9);
    s = n;
  }
});

test('adapt: a hard week repeats the same load', () => {
  const s = calibrated();
  assert.deepEqual(adapt(s, hard, 'fast', {}).loads, s.loads);
  assert.equal(verdict({ ...easy, form: 0.5 }), 'hard', 'all done but sloppy form = hard, not easy');
});

test('adapt: a missed week reduces load slightly, only a few times in a row, never below the minimum', () => {
  const s = calibrated();
  const once = adapt(s, missed, 'steady', {});
  for (const id of Object.keys(s.loads)) {
    assert.ok(once.loads[id] < s.loads[id] || once.loads[id] === 1, `${id} reduced`);
    assert.ok(once.loads[id] >= s.loads[id] * 0.9, `${id} only slightly`);
  }
  let t = s;
  for (let w = 0; w < 10; w++) t = adapt(t, missed, 'steady', {});
  const afterCuts = (() => { let x = s; for (let w = 0; w < MAX_MISSED_CUTS; w++) x = adapt(x, missed, 'steady', {}); return x; })();
  assert.deepEqual(t.loads, afterCuts.loads, 'a long break costs no more than 3 small cuts');
  assert.ok(Object.values(t.loads).every((v) => v > 0));
  assert.equal(adapt(t, hard, 'steady', {}).missedRun, 0, 'coming back resets the run');
});

test('adapt: a paused week changes nothing (no cut, no active week)', () => {
  const s = calibrated();
  assert.deepEqual(adapt(s, paused, 'fast', {}), s);
});

test('adapt: baseline test sets loads from your maxes; easy weeks stay under the PR ceiling', () => {
  const s0 = initialState({ level: 'beginner', equipment: [] });
  const prs = { pushup: 20, squat: 30, plank: 60, reverse_lunge: 10, diamond_pushup: 8 };
  const s1 = adapt(s0, { ...easy, tested: true }, 'fast', prs);
  assert.equal(s1.loads.pushup, 20 * LOAD_FROM_PR);
  assert.equal(s1.baselineDone, true);
  let s = s1;
  for (let w = 0; w < 10; w++) s = adapt(s, easy, 'fast', prs);
  assert.ok(Math.abs(s.loads.pushup - 20 * PR_CEILING) < 1e-9, 'stops at 75% of PR until the next test');
});

// ---------- stages ----------

test('stages: 5 stages, advance only when every milestone is met, never down', () => {
  assert.deepEqual([...STAGES], ['Starter', 'Base', 'Build', 'Strong', 'Elite']);
  const st = { prs: { pushup: 5, squat: 15, plank: 20 }, form: 0.65, weekDays: [2, 3], equipment: [] as const };
  assert.equal(advanceStage(0, st), 1);
  assert.equal(advanceStage(0, { ...st, weekDays: [3, 1, 3] }), 0, 'consistency must be consecutive weeks');
  assert.equal(advanceStage(0, { ...st, form: 0.5 }), 0);
  const ms = milestones(1, st);
  assert.ok(!ms.some((m) => m.label.startsWith('Pull-ups')), 'no pull-up goal without a bar');
  const p = stageProgress(ms);
  assert.ok(p > 0 && p < 1);
  assert.equal(advanceStage(4, { prs: { pushup: 999, squat: 999, plank: 999 }, form: 1, weekDays: Array(9).fill(7), equipment: [] }), 4, 'Elite is the top');
});

// ---------- streak ----------

const d = (i: number) => addDays('2026-12-07', i); // Monday
const plannedTrain = (date: string): PlannedDay => ({ date, kind: 'train', tasks: [{ exerciseId: 'squat', sets: 2, target: 10, unit: 'reps' }] });
const did = (date: string, reps = 20): SetLog => ({ date, exerciseId: 'squat', validReps: reps, form: 0.9 });

test('streak: done days count; rest days and today do not break it', () => {
  const planned = [0, 2, 4].map((i) => plannedTrain(d(i)));
  const days = dayStatuses(d(0), d(4), planned, [did(d(0)), did(d(2))], []);
  assert.deepEqual(days.map((x) => x.status), ['done', 'rest', 'done', 'rest', 'pending']);
  assert.equal(streak(days), 2);
});

test('streak: one missed day a week is forgiven; a second one resets', () => {
  const planned = [0, 1, 2, 3].map((i) => plannedTrain(d(i)));
  const one = dayStatuses(d(0), d(3), planned, [did(d(0)), did(d(2)), did(d(3))], []);
  assert.equal(streak(one), 3);
  const two = dayStatuses(d(0), d(3), planned, [did(d(0)), did(d(3))], []);
  assert.equal(streak(two), 1);
});

test('streak: pause keeps it (paused planned days are not missed)', () => {
  const planned = [0, 1, 2, 3, 4, 7, 8].map((i) => plannedTrain(d(i)));
  const sets = [did(d(0)), did(d(1)), did(d(8))];
  const pauses = [{ from: d(2), to: d(7) }];
  const days = dayStatuses(d(0), d(8), planned, sets, pauses);
  assert.ok(days.filter((x) => x.date >= d(2) && x.date <= d(7)).every((x) => x.status === 'paused'));
  assert.equal(streak(days), 3);
  assert.equal(streak(dayStatuses(d(0), d(8), planned, sets, [])), 1, 'without the pause the misses reset it');
});

test('streak: partial work or invalid reps do not count the day', () => {
  const planned = [plannedTrain(d(0))];
  assert.equal(dayStatuses(d(0), d(1), planned, [did(d(0), 19)], [])[0].status, 'missed');
  assert.equal(dayStatuses(d(0), d(1), planned, [did(d(0), -5)], [])[0].status, 'missed', 'negative reps never help');
});

// ---------- week results and PRs ----------

test('weekResult: completion, rep-weighted form, test detection, paused week', () => {
  const planned: PlannedDay[] = [
    { date: d(0), kind: 'test', tasks: [{ exerciseId: 'squat', sets: 1, target: 1, unit: 'reps', max: true }] },
    plannedTrain(d(2)),
  ];
  const r = weekResult(d(0), planned, [did(d(0), 30), { ...did(d(2), 10), form: 0.6 }], []);
  assert.equal(r.completion, 0.75);
  assert.ok(Math.abs(r.form! - (30 * 0.9 + 10 * 0.6) / 40) < 1e-9);
  assert.equal(r.tested, true);
  assert.equal(r.activeDays, 2);
  assert.equal(weekResult(d(0), planned, [], [{ from: d(0), to: null }]).paused, true);
  assert.deepEqual(personalRecords([did(d(0), 30), did(d(2), 12), { date: d(1), exerciseId: 'plank', validReps: 20, form: 1 }]), { squat: 30, plank: 40 });
});

// ---------- nutrition ----------

test('nutrition: Mifflin-St Jeor values and targets', () => {
  assert.equal(mifflin(80, 180, 30, 'male'), 1780);
  assert.equal(mifflin(60, 165, 25, 'female'), 1345.25);
  const t = dailyTargets({ weightKg: 80, heightCm: 180, age: 30, sex: 'male', goal: 'lose_fat', pace: 'steady' });
  assert.equal(t.kcal, Math.round((1780 * 1.45 * 0.85) / 10) * 10);
  assert.equal(t.proteinG, 160);
  assert.deepEqual(t.warnings, []);
  const bulk = dailyTargets({ weightKg: 80, heightCm: 180, age: 30, sex: 'male', goal: 'build_muscle', pace: 'steady' });
  assert.ok(bulk.kcal > t.kcal);
});

test('nutrition: warnings for extreme cases', () => {
  const under = dailyTargets({ weightKg: 50, heightCm: 180, age: 25, sex: 'female', goal: 'lose_fat', pace: 'fast' });
  assert.equal(under.goal, 'get_fit', 'no weight loss when underweight');
  assert.match(under.warnings.join(' '), /under 18.5/);
  const low = dailyTargets({ weightKg: 45, heightCm: 150, age: 70, sex: 'female', goal: 'lose_fat', pace: 'fast' });
  assert.ok(low.kcal >= 1200);
  assert.match(low.warnings.join(' '), /very low calories/);
  const teen = dailyTargets({ weightKg: 70, heightCm: 170, age: 15, sex: 'unspecified', goal: 'lose_fat', pace: 'fast' });
  assert.equal(teen.goal, 'get_fit');
  for (const pace of PACES) for (const age of [16, 17, 18]) {
    const who = { weightKg: 90, heightCm: 170, age, sex: 'male', pace } as const;
    const cut = dailyTargets({ ...who, goal: 'lose_fat' }).kcal, keep = dailyTargets({ ...who, goal: 'get_fit' }).kcal;
    assert.ok(age < 18 ? cut === keep : cut < keep, `${age}, ${pace}: under 18 never gets a cut`);
  }
  const big = dailyTargets({ weightKg: 160, heightCm: 170, age: 40, sex: 'male', goal: 'lose_fat', pace: 'steady' });
  assert.match(big.warnings.join(' '), /doctor/);
  assert.ok(big.proteinG <= 2.0 * 25 * 1.7 * 1.7 + 5, 'protein from a reference weight, not 320 g');
});

// ---------- rollover ----------

test('rollover: closes each past week in order; long absence = a few small cuts; pause week untouched', () => {
  const s = calibrated();
  const planned = [0, 2, 4, 7, 9, 11].map((i) => plannedTrain(d(i)));
  const sets = [0, 2, 4].map((i) => did(d(i)));
  // week 1 all done (easy), week 2 paused, then 6 empty weeks
  const r = rollover(s, d(0), d(56), 'steady', planned, sets, [{ from: d(7), to: d(13) }]);
  assert.equal(r.state.activeWeeks, 1);
  assert.equal(r.state.missedRun, 6);
  assert.equal(r.lastVerdict, 'missed');
  const afterEasy = adapt(s, easy, 'steady', {}).loads.squat;
  assert.ok(Math.abs(r.state.loads.squat - afterEasy * 0.95 ** 3) < 1e-9, 'easy raise, then only 3 cuts');
  assert.deepEqual(rollover(s, d(56), d(56), 'steady', planned, sets, []).state, s, 'same week: nothing to close');
  assert.deepEqual(rollover(s, null, d(56), 'steady', planned, sets, []).state, s, 'no plan yet: nothing to close');
});

test('journeyStats: paused weeks left out of consistency; PRs over all time', () => {
  const sets = [did(d(0), 25), did(d(1)), did(d(14))];
  const st = journeyStats(d(0), d(21), [], sets, [{ from: d(7), to: d(13) }]);
  assert.deepEqual(st.weekDays, [2, 1]);
  assert.equal(st.prs.squat, 25);
  assert.equal(st.form, 0.9);
});

test('streakRuns: best keeps the longest run after a reset', () => {
  const st = (date: string, status: 'done' | 'missed' | 'rest') => ({ date, status });
  // Week of Mon 2026-12-07: 3 done, then 2 misses (2nd resets), then 1 done.
  const days = [st('2026-12-07', 'done'), st('2026-12-08', 'done'), st('2026-12-09', 'done'),
    st('2026-12-10', 'missed'), st('2026-12-11', 'missed'), st('2026-12-12', 'done')];
  assert.deepEqual(streakRuns(days), { current: 1, best: 3 });
  assert.deepEqual(streakRuns([]), { current: 0, best: 0 });
});

test('weekStrip: past days keep status, future days show planned or rest', () => {
  const task = { exerciseId: 'pushup', sets: 1, target: 10, unit: 'reps' } as const;
  const planned: PlannedDay[] = [{ date: '2026-12-08', kind: 'train', tasks: [task] }, { date: '2026-12-12', kind: 'train', tasks: [task] }];
  const sets: SetLog[] = [{ date: '2026-12-08', exerciseId: 'pushup', validReps: 5, form: 0.9 }];
  const statuses = dayStatuses('2026-12-08', '2026-12-10', planned, sets, []);
  const w = weekStrip('2026-12-10', statuses, planned, sets);
  assert.equal(w.length, 7);
  assert.equal(w[0].date, '2026-12-07');
  assert.deepEqual(w.map((d) => d.status), ['none', 'missed', 'rest', 'rest', 'rest', 'planned', 'rest']);
  assert.equal(w[1].share, 0.5);
  assert.equal(w[5].plan?.date, '2026-12-12');
});
