// Loads "Your Journey": plan state, this week's days, streak, stage. Rolls the plan over when a new
// week has started (closing each finished week once). All maths is in @pr/core (plan.ts, journey.ts).
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  addDays, advanceStage, formatSeconds, dailyTargets, dayShare, dayStatuses, initialState, journeyStats, localToday,
  milestones, rollover, stageProgress, streak, taskShare, weekPlan, weekStart, weekday,
  type Equipment, type Goal, type Level, type Pace, type Pause, type PlanState, type PlannedDay,
  type Profile, type SetLog, type Sex, type Task, type Verdict,
} from '@pr/core';
import { supabase } from './supabase';

type PlanRow = {
  id: string; start_date: string; pace: Pace; equipment: Equipment[]; stage: number; loads: Record<string, number>;
  baseline_done: boolean; active_weeks: number; since_test: number; missed_run: number;
  week_start: string | null; last_verdict: Verdict | null; pauses: Pause[];
};

const toState = (p: PlanRow): PlanState => ({
  stage: p.stage, loads: p.loads, baselineDone: p.baseline_done, activeWeeks: p.active_weeks,
  sinceTest: p.since_test, missedRun: p.missed_run,
});
const fromState = (s: PlanState) => ({
  stage: s.stage, loads: s.loads, baseline_done: s.baselineDone, active_weeks: s.activeWeeks,
  since_test: s.sinceTest, missed_run: s.missedRun,
});
const levelOf = (p: Profile): Level => (p.level as Level) ?? 'beginner';

export type Journey = {
  plan: PlanRow;
  today: string;
  /** Today's planned day, or null on a rest day. */
  todayPlan: PlannedDay | null;
  todayDone: boolean;
  /** The next planned day after today in this week, if any. */
  nextDay: PlannedDay | null;
  /** What "Start today's plan" opens: the first unfinished task today, else the next day's first. */
  nextTask: Task | null;
  week: PlannedDay[];
  streak: number;
  pausedNow: boolean;
  formPct: number | null;
  stageProgress: number;
  milestones: ReturnType<typeof milestones>;
  targets: ReturnType<typeof dailyTargets> | null;
};

/** Local date of a timestamp. */
const dateOf = (iso: string) => localToday(new Date(iso));

async function fetchAll(userId: string, plan: PlanRow) {
  const [tasks, sessions] = await Promise.all([
    supabase!.from('daily_tasks').select('on_date, kind, tasks').eq('plan_id', plan.id).order('on_date').limit(2000),
    supabase!.from('workout_sessions').select('exercise_id, started_at, valid_reps, form_avg')
      .eq('user_id', userId).not('ended_at', 'is', null)
      .gte('started_at', `${addDays(plan.start_date, -1)}T00:00:00Z`).order('started_at').limit(5000),
  ]);
  if (tasks.error) throw new Error(tasks.error.message);
  if (sessions.error) throw new Error(sessions.error.message);
  const planned: PlannedDay[] = (tasks.data ?? []).map((t) => ({ date: t.on_date, kind: t.kind, tasks: t.tasks as Task[] }));
  const sets: SetLog[] = (sessions.data ?? []).map((s) => ({
    date: dateOf(s.started_at), exerciseId: s.exercise_id, validReps: s.valid_reps, form: s.form_avg,
  }));
  return { planned, sets };
}

/** Writes the planned days of a week (from `fromWeekday` on). Existing dates are kept as they are. */
async function planDays(plan: PlanRow, monday: string, state: PlanState, level: Level, opts: { from?: number; test?: boolean } = {}) {
  const week = weekPlan(state, { level, pace: plan.pace, equipment: plan.equipment }, opts);
  const rows = week.days.map((d) => ({
    plan_id: plan.id, on_date: addDays(monday, d.weekday), kind: d.kind, tasks: d.tasks,
    title: d.kind === 'test' ? 'Test day' : 'Training',
  }));
  if (!rows.length) return;
  const { error } = await supabase!.from('daily_tasks').upsert(rows, { onConflict: 'plan_id,on_date', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function loadJourney(profile: Profile): Promise<Journey> {
  if (!supabase) throw new Error('Backend not configured');
  const userId = profile.id;
  const level = levelOf(profile);
  const today = localToday();
  const monday = weekStart(today);

  let { data: plan, error } = await supabase.from('transformation_plans').select('*').eq('user_id', userId).maybeSingle<PlanRow>();
  if (error) throw new Error(error.message);
  if (!plan) {
    // Users who onboarded before Your Pace existed: defaults (steady, no equipment).
    const created = await supabase.from('transformation_plans')
      .insert({ ...fromState(initialState({ level, equipment: [] })), start_date: today })
      .select('*').single<PlanRow>();
    if (created.error) throw new Error(created.error.message);
    plan = created.data;
  }

  let { planned, sets } = await fetchAll(userId, plan);

  if (plan.week_start !== monday) {
    const r = rollover(toState(plan), plan.week_start, monday, plan.pace, planned, sets, plan.pauses);
    const stats = journeyStats(plan.start_date, monday, planned, sets, plan.pauses);
    const state = { ...r.state, stage: advanceStage(r.state.stage, { ...stats, equipment: plan.equipment }) };
    // First week: plan from today, so nothing before sign-up counts as missed.
    await planDays(plan, monday, state, level, { from: plan.week_start === null ? weekday(today) : 0 });
    const patch = { ...fromState(state), week_start: monday, last_verdict: r.lastVerdict ?? plan.last_verdict };
    const { error: e } = await supabase.from('transformation_plans').update(patch).eq('id', plan.id);
    if (e) throw new Error(e.message);
    plan = { ...plan, ...patch };
    ({ planned, sets } = await fetchAll(userId, plan));
  }

  const statuses = dayStatuses(plan.start_date, today, planned, sets, plan.pauses);
  // Consistency counts finished weeks only; this week can't break a run before it's over.
  const stats = journeyStats(plan.start_date, monday, planned, sets, plan.pauses);
  // Milestones met mid-week unlock the next stage right away (stages never go down).
  const stage = advanceStage(plan.stage, { ...stats, equipment: plan.equipment });
  if (stage !== plan.stage) {
    const { error: e } = await supabase.from('transformation_plans').update({ stage }).eq('id', plan.id);
    if (!e) plan = { ...plan, stage };
  }
  const ms = milestones(plan.stage, { ...stats, equipment: plan.equipment });
  const week = planned.filter((p) => p.date >= monday && p.date < addDays(monday, 7));
  const todayPlan = week.find((p) => p.date === today) ?? null;
  const pausedNow = plan.pauses.some((p) => p.to === null || p.to >= today);
  const todaySets = sets.filter((x) => x.date === today);
  const nextDay = week.find((p) => p.date > today) ?? null;
  const open = todayPlan?.tasks.find((t) => taskShare(t, todaySets) < 1) ?? null;
  const canEstimate = profile.weight_kg && profile.height_cm && profile.age && profile.goal;

  return {
    plan,
    today,
    todayPlan,
    todayDone: todayPlan ? dayShare(todayPlan, sets) >= 1 : false,
    nextDay,
    nextTask: open ?? nextDay?.tasks[0] ?? null,
    week,
    streak: streak(statuses),
    pausedNow,
    formPct: stats.form === null ? null : Math.round(stats.form * 100),
    stageProgress: stageProgress(ms),
    milestones: ms,
    targets: canEstimate ? dailyTargets({
      weightKg: profile.weight_kg!, heightCm: profile.height_cm!, age: profile.age!,
      sex: (profile.sex as Sex) ?? 'unspecified', goal: profile.goal as Goal, pace: plan.pace,
    }) : null,
  };
}

/** Pause from today, or resume (a pause started today and ended today is dropped). */
export async function setPaused(plan: PlanRow, paused: boolean) {
  const today = localToday();
  const open = plan.pauses.filter((p) => p.to === null);
  let pauses = plan.pauses.filter((p) => p.to !== null);
  if (paused && !open.length) pauses = [...pauses, { from: today, to: null }];
  if (!paused) for (const p of open) if (p.from < today) pauses.push({ from: p.from, to: addDays(today, -1) });
  // Keep the list small: oldest pauses go first (the DB caps its size).
  pauses = pauses.slice(-40);
  const { error } = await supabase!.from('transformation_plans').update({ pauses }).eq('id', plan.id);
  if (error) throw new Error(error.message);
}

/** New pace. Re-plans the rest of this week (days after today); past days and today stay as they were. */
export async function setPace(plan: PlanRow, pace: Pace, profile: Profile) {
  const today = localToday();
  const { error } = await supabase!.from('transformation_plans').update({ pace }).eq('id', plan.id);
  if (error) throw new Error(error.message);
  const del = await supabase!.from('daily_tasks').delete().eq('plan_id', plan.id).gt('on_date', today);
  if (del.error) throw new Error(del.error.message);
  const monday = weekStart(today);
  const kept = await supabase!.from('daily_tasks').select('kind').eq('plan_id', plan.id).gte('on_date', monday).lte('on_date', today);
  if (kept.error) throw new Error(kept.error.message);
  const hasTest = (kept.data ?? []).some((d) => d.kind === 'test');
  // Sunday: nothing left to re-plan this week; the new pace starts on Monday.
  if (weekday(today) < 6) await planDays({ ...plan, pace }, monday, toState(plan), levelOf(profile), { from: weekday(today) + 1, test: !hasTest });
}


export function useJourney(profile: Profile | null) {
  const [data, setData] = useState<Journey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    if (!profile) return;
    loadJourney(profile).then((j) => { setData(j); setError(null); }, (e: Error) => setError(e.message));
  }, [profile]);
  useFocusEffect(reload); // also when coming back from a set: refresh streak and progress
  return { data, error, reload };
}

const NAMES: Record<string, string> = {
  pushup: 'Push-ups', squat: 'Squats', plank: 'Plank', reverse_lunge: 'Reverse lunges', diamond_pushup: 'Diamond push-ups', pullup: 'Pull-ups',
};
export const exerciseName = (id: string) => NAMES[id] ?? id;
export const taskText = (t: Task) =>
  `${exerciseName(t.exerciseId)} · ${t.max ? 'max effort, 1 set' : `${t.sets}×${t.unit === 'seconds' ? formatSeconds(t.target) : t.target}`}`;
