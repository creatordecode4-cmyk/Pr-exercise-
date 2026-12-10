// "Your Pace": an adaptive plan. Only ever THIS week is planned; there is no calendar and no end date.
// Progress = stages, unlocked by milestones. Load moves with how last week actually went.
import type { Level } from './profile.ts';

export const PACES = ['slow', 'steady', 'fast'] as const;
export type Pace = (typeof PACES)[number];
export const EQUIPMENT = ['pullup_bar'] as const;
export type Equipment = (typeof EQUIPMENT)[number];

/** Training days per week. Always leaves at least 2 rest days. */
export const DAYS_PER_WEEK: Record<Pace, number> = { slow: 3, steady: 4, fast: 5 };
/** Load raise after an easy week. */
export const STEP: Record<Pace, number> = { slow: 0.05, steady: 0.075, fast: 0.1 };
/** No week ever raises load by more than this. */
export const MAX_RAISE = 0.1;
/** After a missed week. */
export const MISSED_CUT = 0.05;
/** Cuts stop after this many missed weeks in a row: coming back after a break is not punished further. */
export const MAX_MISSED_CUTS = 3;
/** A PR test every this many ACTIVE weeks (paused or empty weeks don't count). */
export const RETEST_EVERY = 3;
/** Training load as a share of your PR (tested max). Easy weeks can't push past PR_CEILING until a retest. */
export const LOAD_FROM_PR = 0.6;
export const PR_CEILING = 0.75;

type Move = { id: string; unit: 'reps' | 'seconds'; min: number; start: Record<Level, number>; needs?: Equipment };
/** Bodyweight moves the referee can judge. start = per-set target before a baseline test. */
export const MOVES: readonly Move[] = [
  { id: 'pushup', unit: 'reps', min: 1, start: { beginner: 5, intermediate: 10, advanced: 18 } },
  { id: 'squat', unit: 'reps', min: 3, start: { beginner: 10, intermediate: 18, advanced: 28 } },
  { id: 'plank', unit: 'seconds', min: 10, start: { beginner: 20, intermediate: 40, advanced: 70 } },
  { id: 'reverse_lunge', unit: 'reps', min: 2, start: { beginner: 6, intermediate: 10, advanced: 16 } },
  { id: 'diamond_pushup', unit: 'reps', min: 1, start: { beginner: 3, intermediate: 6, advanced: 12 } },
  { id: 'pullup', unit: 'reps', min: 1, start: { beginner: 1, intermediate: 4, advanced: 8 }, needs: 'pullup_bar' },
];
const SETS: Record<Level, number> = { beginner: 3, intermediate: 3, advanced: 4 };
/** Which weekdays (0 = Mon) are training days. Spread out, rest days in between. */
const SLOTS: Record<number, number[]> = { 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5] };

export const movesFor = (equipment: readonly Equipment[]) => MOVES.filter((m) => !m.needs || equipment.includes(m.needs));
const move = (id: string) => MOVES.find((m) => m.id === id)!;

export type Loads = Record<string, number>;
export type PRs = Record<string, number>;

export type PlanState = {
  /** 0 = Starter ... 4 = Elite. */
  stage: number;
  /** Per-set target per exercise, unrounded (rounding happens when shown). */
  loads: Loads;
  baselineDone: boolean;
  activeWeeks: number;
  /** Active weeks since the last test. */
  sinceTest: number;
  missedRun: number;
};

export type Task = {
  exerciseId: string;
  sets: number;
  /** Per set. For a test: 1 (any valid rep finishes it), and `max` says "as many as you can". */
  target: number;
  unit: 'reps' | 'seconds';
  max?: true;
};
export type PlanDay = { weekday: number; kind: 'train' | 'test'; tasks: Task[] };
export type WeekPlan = { days: PlanDay[] };

export type PlanSettings = { level: Level; pace: Pace; equipment: readonly Equipment[] };

export function initialState({ level, equipment }: Omit<PlanSettings, 'pace'>): PlanState {
  const loads: Loads = {};
  for (const m of movesFor(equipment)) loads[m.id] = m.start[level];
  return { stage: 0, loads, baselineDone: false, activeWeeks: 0, sinceTest: 0, missedRun: 0 };
}

export const testDue = (s: PlanState) => !s.baselineDone || s.sinceTest >= RETEST_EVERY;

/** The tests: one max-effort set of each core move. */
const testTasks = (equipment: readonly Equipment[]): Task[] =>
  movesFor(equipment).filter((m) => ['pushup', 'squat', 'plank', 'pullup'].includes(m.id))
    .map((m) => ({ exerciseId: m.id, sets: 1, target: 1, unit: m.unit, max: true }));

/**
 * This week only. Two alternating day types so each move gets rest between sessions.
 * `from`: first weekday to plan (0 = Mon). A plan made mid-week (new user, pace change) skips days
 * already gone; if no training slot is left, today becomes the one session. `test: false` stops a
 * second test being planned in a week that already has one.
 */
export function weekPlan(
  state: PlanState, { level, pace, equipment }: PlanSettings, opts: { from?: number; test?: boolean } = {},
): WeekPlan {
  const from = opts.from ?? 0;
  const moves = movesFor(equipment).map((m) => m.id);
  const dayA = ['pushup', 'squat', 'plank'].filter((id) => moves.includes(id));
  const dayB = [moves.includes('pullup') ? 'pullup' : 'diamond_pushup', 'reverse_lunge', 'plank'];
  const task = (id: string): Task => ({
    exerciseId: id,
    sets: SETS[level],
    target: Math.max(move(id).min, Math.round(state.loads[id] ?? move(id).start[level])),
    unit: move(id).unit,
  });
  let slots = SLOTS[DAYS_PER_WEEK[pace]].filter((w) => w >= from);
  if (!slots.length) slots = [Math.min(from, 6)];
  const test = (opts.test ?? true) && testDue(state);
  const days = slots.map((weekday, i): PlanDay =>
    i === 0 && test
      ? { weekday, kind: 'test', tasks: testTasks(equipment) }
      : { weekday, kind: 'train', tasks: (i % 2 === 0 ? dayA : dayB).map(task) });
  return { days };
}

// ---------- weekly adaptation ----------

export type WeekResult = {
  /** 0..1: share of planned work done with valid reps. */
  completion: number;
  /** Mean form score 0..1 of valid reps, null if none. */
  form: number | null;
  /** Days with any valid training. */
  activeDays: number;
  /** The whole week was paused (illness, travel). */
  paused: boolean;
  /** A baseline / PR test was done this week. */
  tested: boolean;
};
export type Verdict = 'easy' | 'hard' | 'missed' | 'paused';

export const EASY = { completion: 0.9, form: 0.8 } as const;
export const MISSED_BELOW = 0.25;

export function verdict(r: WeekResult): Verdict {
  if (r.paused) return 'paused';
  if (r.completion < MISSED_BELOW) return 'missed';
  if (r.completion >= EASY.completion && (r.form ?? 0) >= EASY.form) return 'easy';
  return 'hard';
}

/** Next week's state. Never punishes: hard weeks repeat, missed weeks cut a little, a few times at most. */
export function adapt(s: PlanState, r: WeekResult, pace: Pace, prs: PRs): PlanState {
  const v = verdict(r);
  if (v === 'paused') return s;
  const active = r.activeDays > 0 ? 1 : 0;
  const next: PlanState = {
    ...s,
    loads: { ...s.loads },
    activeWeeks: s.activeWeeks + active,
    sinceTest: r.tested ? 0 : s.sinceTest + active,
    baselineDone: s.baselineDone || r.tested,
    missedRun: v === 'missed' ? s.missedRun + 1 : 0,
  };
  for (const [id, cur] of Object.entries(s.loads)) {
    const m = move(id);
    const pr = prs[id];
    let load = cur;
    if (r.tested && !s.baselineDone && pr) load = pr * LOAD_FROM_PR; // first calibration: set, not raise
    else if (v === 'easy') {
      // Raise by the pace step, but not past PR_CEILING of your tested max: the next PR test lifts that
      // ceiling. Never lowers load just because the ceiling is below it.
      const raised = cur * (1 + Math.min(STEP[pace], MAX_RAISE));
      load = Math.max(cur, Math.min(raised, pr ? pr * PR_CEILING : Infinity));
    } else if (v === 'missed' && next.missedRun <= MAX_MISSED_CUTS) load = cur * (1 - MISSED_CUT);
    next.loads[id] = Math.max(m.min, load);
  }
  return next;
}

// ---------- stages ----------

export const STAGES = ['Starter', 'Base', 'Build', 'Strong', 'Elite'] as const;

type StageRule = {
  /** PR targets, max reps (seconds for plank) in one valid set. */
  prs: Partial<Record<string, number>>;
  /** Mean form score over recent weeks. */
  form: number;
  /** Consistency: at least `days` active days a week, `weeks` active weeks in a row. */
  days: number;
  weeks: number;
};
export const STAGE_RULES: readonly StageRule[] = [
  { prs: { pushup: 5, squat: 15, plank: 20 }, form: 0.6, days: 2, weeks: 2 },
  { prs: { pushup: 12, squat: 25, plank: 45, pullup: 1 }, form: 0.7, days: 3, weeks: 3 },
  { prs: { pushup: 20, squat: 40, plank: 75, pullup: 4 }, form: 0.75, days: 3, weeks: 4 },
  { prs: { pushup: 30, squat: 55, plank: 120, pullup: 8 }, form: 0.8, days: 4, weeks: 4 },
  { prs: { pushup: 45, squat: 75, plank: 180, pullup: 12 }, form: 0.85, days: 4, weeks: 6 },
];

export type Milestone = { label: string; value: number; target: number; met: boolean };
export type StageStats = {
  prs: PRs;
  form: number | null;
  /** Active days per week, oldest first, paused weeks left out. */
  weekDays: readonly number[];
  equipment: readonly Equipment[];
};

const NAMES: Record<string, string> = { pushup: 'Push-ups', squat: 'Squats', plank: 'Plank (s)', pullup: 'Pull-ups' };

/** Milestones of a stage and how far along each is. Pull-up targets only count with a bar. */
export function milestones(stage: number, st: StageStats): Milestone[] {
  const rule = STAGE_RULES[Math.min(stage, STAGE_RULES.length - 1)];
  const out: Milestone[] = Object.entries(rule.prs)
    .filter(([id]) => id !== 'pullup' || st.equipment.includes('pullup_bar'))
    .map(([id, target]) => ({ label: `${NAMES[id]} PR`, value: st.prs[id] ?? 0, target: target!, met: (st.prs[id] ?? 0) >= target! }));
  const formPct = Math.round((st.form ?? 0) * 100);
  out.push({ label: 'Form score %', value: formPct, target: Math.round(rule.form * 100), met: formPct >= Math.round(rule.form * 100) });
  let run = 0;
  for (let i = st.weekDays.length - 1; i >= 0 && st.weekDays[i] >= rule.days; i--) run++;
  out.push({ label: `Weeks with ${rule.days}+ active days`, value: run, target: rule.weeks, met: run >= rule.weeks });
  return out;
}

/** 0..1, the mean of each milestone's progress (each capped at 1). */
export const stageProgress = (ms: readonly Milestone[]) =>
  ms.reduce((s, m) => s + Math.min(1, m.target > 0 ? m.value / m.target : 1), 0) / ms.length;

/** Moves up one stage when every milestone of the current one is met. Never moves down. */
export function advanceStage(stage: number, st: StageStats): number {
  return stage < STAGES.length - 1 && milestones(stage, st).every((m) => m.met) ? stage + 1 : stage;
}
