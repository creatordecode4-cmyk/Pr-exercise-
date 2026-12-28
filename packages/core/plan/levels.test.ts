import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATCH_CAMERA_EXERCISES, EXERCISES as REFEREES } from '../referee/index.ts';
import { CATALOG } from '../catalog.ts';
import {
  applySession, clampAmount, earnedLevel, exerciseMet, finishAtLevel, goalMet, INITIAL_PLAN, isUnlocked, lockInfo, parseLevelProgress, switchLevel, LEVEL_PLANS, LEVEL_UP_STREAK, nextDayAfter, parsePlanState,
  PLAN_LEVELS, planDay, practiceStreak, progressText, repsDone, setTarget, setTimer, timerGoal, targetText, WARM_UP, needsWeightSafety, type LevelState, type PlanResults,
} from './levels.ts';

const met = (level: LevelState['level'], day: 1 | 2 | 3, bump = 0): PlanResults =>
  Object.fromEntries(planDay(level, day).exercises.map((e) => [e.key, Array.from({ length: e.sets }, (_, i) => setTarget(e, i) + bump)]));

test('plan data is valid for every level and day', () => {
  for (const level of PLAN_LEVELS) {
    const p = LEVEL_PLANS[level];
    assert.equal(p.level, level);
    assert.deepEqual(p.days.map((d) => d.day), [1, 2, 3]);
    for (const d of p.days) {
      assert.ok(d.exercises.length >= 4, `${level} day ${d.day}`);
      const keys = d.exercises.map((e) => e.key);
      assert.equal(new Set(keys).size, keys.length, `${level} day ${d.day}: unique keys`);
      for (const e of d.exercises) {
        const at = `${level} ${d.day} ${e.key}`;
        assert.match(e.key, /^[a-z][a-z0-9_]*$/, at);
        assert.ok(e.name && e.tip.length > 10, at);
        assert.ok(Number.isInteger(e.sets) && e.sets >= 1 && e.sets <= 5, at);
        assert.ok(e.repsLow > 0 && e.repsHigh >= e.repsLow, at);
        if (e.setTargets) assert.equal(e.setTargets.length, e.sets, at);
        assert.ok(e.repsHigh <= (e.unit === 'seconds' ? 600 : 300), at);
      }
    }
  }
  // Advanced: 3 sets (the reverse curl is the one 2-set finisher), weighted + archer push-ups.
  assert.ok(LEVEL_PLANS.advanced.days.flatMap((d) => d.exercises).filter((e) => e.sets === 3).length >= 17);
  assert.ok(LEVEL_PLANS.advanced.days[0].exercises.some((e) => e.key === 'archer_pushup' && e.perSide));
  // Bar exercises carry the badge.
  for (const k of ['dead_hang', 'wide_pullup', 'chinup', 'weighted_pullup', 'weighted_chinup', 'hanging_leg_raise']) {
    const e = PLAN_LEVELS.flatMap((l) => LEVEL_PLANS[l].days.flatMap((d) => d.exercises)).find((x) => x.key === k)!;
    assert.equal(e.needsBar, true, k);
  }
  assert.deepEqual([WARM_UP.sets, WARM_UP.unit, targetText(WARM_UP)], [1, 'seconds', '1 x 30 s']);
  for (const e of PLAN_LEVELS.flatMap((l) => LEVEL_PLANS[l].days.flatMap((d) => d.exercises))) if (/jumping/.test(e.key)) assert.equal(e.unit, 'seconds', e.key);
});

test('target text', () => {
  const find = (l: LevelState['level'], d: 1 | 2 | 3, k: string) => planDay(l, d).exercises.find((e) => e.key === k)!;
  assert.equal(targetText(find('beginner', 1, 'knee_pushup')), '2 x 15');
  assert.equal(targetText(find('beginner', 1, 'bag_biceps_curl')), '2 x 15-17');
  assert.equal(targetText(find('beginner', 2, 'dead_hang')), '2 x 30-45 s');
  assert.equal(targetText(find('intermediate', 3, 'wall_sit')), '2 sets: 1 min, then 2 min');
  assert.equal(targetText(find('intermediate', 3, 'plank')), '2 x 1 min');
  assert.equal(targetText(find('advanced', 1, 'archer_pushup')), '3 x 6 per side');
  assert.equal(targetText(find('advanced', 3, 'bulgarian_split_squat')), '3 x 10 per leg');
  assert.equal(targetText(find('advanced', 3, 'weighted_wall_sit')), '3 x 90 s');
  assert.equal(targetText(find('advanced', 3, 'hollow_body_hold')), '3 x 30 s');
});

test('the Australian pull-up keeps its stored keys (old sessions still show)', () => {
  const name = (l: LevelState['level'], k: string) => planDay(l, 2).exercises.find((e) => e.key === k)?.name;
  assert.equal(name('intermediate', 'austrian_pullup'), 'Australian pull-up');
  assert.equal(name('advanced', 'weighted_austrian_pullup'), 'Weighted Australian pull-up');
});

test('the low end of a range counts as met; one set short does not', () => {
  const curl = planDay('beginner', 1).exercises.find((e) => e.key === 'bag_biceps_curl')!; // 2 x 15-17
  assert.equal(exerciseMet(curl, [15, 15]), true);
  assert.equal(exerciseMet(curl, [17, 14]), false);
  assert.equal(exerciseMet(curl, [15]), false, 'a set not done');
  assert.equal(exerciseMet(curl, [15, null]), false);
  assert.equal(exerciseMet(curl, undefined), false);
});

test('a workout counts with more than 20 reps; seconds and unfinished sets are not reps', () => {
  const day = planDay('beginner', 1);
  assert.equal(goalMet(day, { knee_pushup: [15, 5] }), false, '20 is not more than 20');
  assert.equal(goalMet(day, { knee_pushup: [15, null], pushup: [6] }), true, '21 over two exercises');
  assert.equal(goalMet(day, { [WARM_UP.key]: [300], unknown: [99] }), false);
  assert.equal(repsDone(planDay('beginner', 2), { dead_hang: [45, 45], front_raise: [15, null] }), 15);
  for (const l of PLAN_LEVELS) for (const d of [1, 2, 3] as const) assert.ok(goalMet(planDay(l, d), met(l, d)), `${l} day ${d} can count`);
});

test('set timer: 3, 2, 1, then seconds up to the goal', () => {
  const at = (ms: number, goal = 30) => { const t = setTimer(ms, goal); return [t.count, t.secs, t.done]; };
  assert.deepEqual([0, 999, 1001, 2999].map((ms) => at(ms)[0]), [3, 3, 2, 1]);
  assert.deepEqual(at(3000), [null, 0, false]);
  assert.deepEqual(at(32_999), [null, 29, false]);
  assert.deepEqual(at(33_000), [null, 30, true]);
  assert.deepEqual(at(600_000), [null, 30, true], 'the phone slept: never more than the goal');
  const wall = planDay('intermediate', 3).exercises.find((e) => e.key === 'wall_sit')!;
  assert.deepEqual([timerGoal(wall, 0), timerGoal(wall, 1), timerGoal(planDay('beginner', 3).exercises.find((e) => e.key === 'plank')!, 0)], [60, 120, 45]);
});

test('seconds-based holds and per-set targets (wall sit 1 min then 2 min)', () => {
  const hang = planDay('beginner', 2).exercises.find((e) => e.key === 'dead_hang')!;
  assert.equal(exerciseMet(hang, [30, 30]), true);
  assert.equal(exerciseMet(hang, [30, 29]), false);
  const wall = planDay('intermediate', 3).exercises.find((e) => e.key === 'wall_sit')!;
  assert.equal(exerciseMet(wall, [60, 120]), true);
  assert.equal(exerciseMet(wall, [120, 60]), false, 'the 2nd set needs 2 min');
});

test('per-side exercises: the number is per side', () => {
  const archer = planDay('advanced', 1).exercises.find((e) => e.key === 'archer_pushup')!;
  assert.equal(archer.perSide, true);
  assert.equal(exerciseMet(archer, [6, 6, 6]), true);
  assert.equal(exerciseMet(archer, [6, 6, 5]), false);
});

test('level-up: 3 goal-met sessions in a row; a miss resets to 0 and holds; Advanced stays Advanced', () => {
  let s = INITIAL_PLAN;
  assert.deepEqual(s, { level: 'beginner', nextDay: 1, hitStreak: 0 });
  s = applySession(s, true).state; s = applySession(s, true).state;
  assert.equal(progressText(s), '2 of 3 workouts done for Intermediate');
  const miss = applySession(s, false);
  assert.deepEqual(miss.state, { level: 'beginner', nextDay: 1, hitStreak: 0 });
  assert.equal(miss.leveledUp, false);
  s = miss.state;
  for (let i = 0; i < LEVEL_UP_STREAK - 1; i++) s = applySession(s, true).state;
  const up = applySession(s, true);
  assert.equal(up.leveledUp, true);
  assert.deepEqual(up.state, { level: 'intermediate', nextDay: 1, hitStreak: 0 });
  s = up.state;
  for (let i = 0; i < 3; i++) s = applySession(s, true).state;
  assert.equal(s.level, 'advanced');
  for (let i = 0; i < 7; i++) { const r = applySession(s, true); assert.equal(r.leveledUp, false); s = r.state; }
  assert.equal(s.level, 'advanced');
  assert.equal(progressText(s), 'Top level');
  s = applySession(s, false).state;
  assert.equal(s.level, 'advanced', 'never moved down');
});

test('day cycle 1 -> 2 -> 3 -> 1, on every finished session', () => {
  assert.deepEqual([nextDayAfter(1), nextDayAfter(2), nextDayAfter(3)], [2, 3, 1]);
  let s = INITIAL_PLAN;
  const days: number[] = [];
  for (let i = 0; i < 5; i++) { s = applySession(s, i % 2 === 0 ? false : true).state; days.push(s.nextDay); }
  assert.deepEqual(days, [2, 3, 1, 2, 3]);
});

test('stored state: anything broken falls back to the start', () => {
  assert.deepEqual(parsePlanState(null), INITIAL_PLAN);
  assert.deepEqual(parsePlanState({ level: 'expert', nextDay: 7, hitStreak: -1 }), INITIAL_PLAN);
  assert.deepEqual(parsePlanState({ level: 'advanced', nextDay: 2, hitStreak: 1 }), { level: 'advanced', nextDay: 2, hitStreak: 1 });
});

test('stepper bounds, weight safety, practice streak', () => {
  assert.equal(clampAmount('reps', -3), 0);
  assert.equal(clampAmount('reps', 1e6), 300);
  assert.equal(clampAmount('seconds', 12.6), 13);
  assert.equal(clampAmount('reps', Number.NaN), 0);
  const curl = planDay('intermediate', 1).exercises.find((e) => e.key === 'weighted_biceps_curl')!;
  const wrist = planDay('intermediate', 1).exercises.find((e) => e.key === 'wrist_curl')!;
  assert.equal(needsWeightSafety('intermediate', curl), true);
  assert.equal(needsWeightSafety('intermediate', wrist), false);
  assert.equal(needsWeightSafety('advanced', planDay('advanced', 1).exercises[0]), true);
  assert.equal(practiceStreak([], '2026-12-17'), 0);
  assert.equal(practiceStreak(['2026-12-10', '2026-12-12', '2026-12-15', '2026-12-17'], '2026-12-17'), 4);
  assert.equal(practiceStreak(['2026-12-01', '2026-12-10', '2026-12-12'], '2026-12-13'), 2);
  assert.equal(practiceStreak(['2026-12-10'], '2026-12-17'), 0);
});

test('match camera exercises: the four ranked ones, real catalog / referee ids', () => {
  assert.deepEqual([...MATCH_CAMERA_EXERCISES], ['pushup', 'squat', 'pullup', 'plank']);
  for (const id of MATCH_CAMERA_EXERCISES) {
    assert.ok(REFEREES[id], `${id}: referee`);
    assert.ok(CATALOG.some((e) => e.id === id && e.dbId === id), `${id}: catalog row with a dbId`);
  }
});

const at = (level: LevelState['level'], hitStreak: number, nextDay: 1 | 2 | 3 = 1): LevelState => ({ level, nextDay, hitStreak });

test('lock: everyone starts at Beginner, with the levels above locked', () => {
  const p = parseLevelProgress(null, null);
  assert.deepEqual(p, { current: INITIAL_PLAN, parked: {}, unlocked: 'beginner' });
  assert.equal(isUnlocked(p, 'beginner'), true);
  assert.equal(lockInfo(p, 'beginner'), null);
  assert.deepEqual(lockInfo(p, 'intermediate'), { from: 'beginner', first: false, done: 0 });
  assert.deepEqual(lockInfo(p, 'advanced'), { from: 'intermediate', first: true, done: 0 });
  for (const l of ['intermediate', 'advanced'] as const) assert.equal(switchLevel(p, l), p, `${l} never opens while locked`);
});

test('unlock: 3 goal-met sessions in a row open ONE level, and it stays open', () => {
  let p = parseLevelProgress(null, null);
  p = finishAtLevel(p, true).progress;
  assert.equal(lockInfo(p, 'intermediate')?.done, 1, '1/3 sessions');
  p = finishAtLevel(finishAtLevel(p, true).progress, false).progress;
  assert.deepEqual([lockInfo(p, 'intermediate')?.done, p.unlocked], [0, 'beginner'], 'a miss starts again');
  for (let i = 0; i < 2; i++) p = finishAtLevel(p, true).progress;
  const up = finishAtLevel(p, true);
  assert.ok(up.leveledUp);
  p = up.progress;
  assert.deepEqual([p.current.level, p.unlocked], ['intermediate', 'intermediate']);
  assert.deepEqual(lockInfo(p, 'advanced'), { from: 'intermediate', first: false, done: 0 });
  // Back to Beginner, misses, app restarts: Intermediate is still open, Advanced still shut.
  p = finishAtLevel(switchLevel(finishAtLevel(p, true).progress, 'beginner'), false).progress;
  const s = JSON.parse(JSON.stringify(p));
  p = parseLevelProgress(s.current, s.parked, s.unlocked);
  assert.equal(isUnlocked(p, 'intermediate'), true);
  assert.equal(lockInfo(p, 'advanced')?.done, 1, 'counted at Intermediate while you train Beginner');
  assert.deepEqual(switchLevel(p, 'intermediate').current, at('intermediate', 1, 2), 'continues where it stopped');
  assert.equal(switchLevel(p, 'advanced'), p);
});

test('phones from before the lock: a level never earned closes, one earned stays, nothing is thrown away', () => {
  const s = (level: LevelState['level'], ...hits: boolean[]) => hits.map((goalMet) => ({ level, goalMet }));
  assert.equal(earnedLevel([]), 'beginner');
  assert.equal(earnedLevel(s('beginner', true, true, false, true)), 'beginner');
  assert.equal(earnedLevel(s('beginner', true, true, true, false)), 'intermediate');
  assert.equal(earnedLevel([...s('beginner', true, true), ...s('intermediate', false), ...s('beginner', true)]), 'intermediate', 'counted per level');
  assert.equal(earnedLevel(s('intermediate', true, true, true)), 'advanced');
  // Picked Advanced freely: back to Beginner where they stopped; Advanced progress is kept for later.
  const p = parseLevelProgress(at('advanced', 2, 3), { beginner: at('beginner', 1, 2) });
  assert.deepEqual(p.current, at('beginner', 1, 2));
  assert.deepEqual(p.parked.advanced, at('advanced', 2, 3));
  assert.equal(p.unlocked, 'beginner');
  // Earned Intermediate: stays there.
  assert.deepEqual(parseLevelProgress(at('intermediate', 1), null, null, 'intermediate').current, at('intermediate', 1));
  assert.deepEqual(parseLevelProgress('junk', { advanced: 5, beginner: { nextDay: 9 } }, 'expert').parked, { beginner: INITIAL_PLAN });
});

test('levelling up into a level with saved progress continues it', () => {
  const up = finishAtLevel({ current: at('beginner', 2, 3), parked: { intermediate: at('intermediate', 1, 2) }, unlocked: 'intermediate' }, true);
  assert.ok(up.leveledUp);
  assert.deepEqual(up.progress.current, at('intermediate', 1, 2));
  assert.deepEqual(up.progress.parked.beginner, INITIAL_PLAN);
});

test('every muscle of the week can be trained without a bar: each bar exercise says what to do instead', () => {
  for (const l of PLAN_LEVELS) for (const d of LEVEL_PLANS[l].days) for (const e of d.exercises) if (e.needsBar) assert.match(e.alt ?? '', /^No bar: /, `${l} ${e.key}`);
  assert.ok(planDay('beginner', 2).exercises.some((e) => e.key === 'superman_hold' && !e.needsBar && !e.weighted), 'back without equipment');
  assert.deepEqual(LEVEL_PLANS.beginner.days.map((d) => d.title), ['Chest & biceps', 'Back & shoulders', 'Legs & core']);
});

test('tickedResults: only ticked sets count; a tick without a number = the target', async () => {
  const { tickedResults } = await import('./levels.ts');
  const day = planDay('beginner', 1), [a, b] = day.exercises;
  const r = tickedResults(day, { [a.key]: [1], [b.key]: [99] }, { [a.key]: Array(a.sets).fill(true), [b.key]: [false] });
  assert.equal(r[a.key][0], 1);
  assert.equal(r[a.key][1], setTarget(a, 1));
  assert.ok(r[b.key].every((v) => v === null), 'typed but not ticked = not done');
  const all = Object.fromEntries(day.exercises.map((e) => [e.key, Array(e.sets).fill(true)]));
  assert.ok(goalMet(day, tickedResults(day, {}, all)));
  assert.ok(!goalMet(day, tickedResults(day, {}, {})));
});
