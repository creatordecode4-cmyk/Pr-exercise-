// Solo workouts: a level-based plan (Beginner / Intermediate / Advanced), from the owner's notebook (Beginner and
// Intermediate) and designed by us (Advanced). Three days: Day 1, 2, 3. The phone trains them on Monday, Tuesday and
// Wednesday (plan/week.ts); the web page still goes Day 1 -> 2 -> 3 -> 1 whenever the user wants. Reps and seconds are SELF-REPORTED: solo sessions never earn XP, never call
// finish_session and never touch rank or matchmaking. They only move the plan (and the practice streak).
//
// Level-up: a workout counts ("goal met") when MORE THAN LEVEL_UP_REPS reps were done in it, all exercises together.
// 3 of those in a row at the same level -> the next level. A workout with fewer resets the count to 0;
// nobody is ever moved down. Everyone starts at Beginner; the levels above are locked until earned. Pure; unit-tested in levels.test.ts.
// Exercise keys are plain strings (no link to the exercises table or the camera catalog).
import { daysBetween } from '../dates.ts';
import { missedWorkout } from './week.ts';

export const PLAN_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type PlanLevel = (typeof PLAN_LEVELS)[number];
export const PLAN_LEVEL_NAME: Record<PlanLevel, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export type PlanDayNo = 1 | 2 | 3;
export const PLAN_DAYS: readonly PlanDayNo[] = [1, 2, 3];

/** Workouts in a row that must count to move up a level. */
export const LEVEL_UP_STREAK = 3;
/** A workout counts with more than this many reps (owner's rule). Seconds and the warm-up are not reps. */
export const LEVEL_UP_REPS = 20;
/** Practice streak: a session within this many days of the last one always keeps the streak. Scheduled rest days never break it. */
export const STREAK_GAP_DAYS = 3;
/** Biggest number the reps / seconds steppers accept (a typo guard, not a training limit). */
export const MAX_REPS = 300;
export const MAX_SECONDS = 600;

/** Shown on every Advanced day and on every weighted exercise. General guidance, not medical advice. */
export const WEIGHT_SAFETY = 'Use a backpack with light weight (start 2-5 kg), add at most 1 kg per week, stop if anything hurts, never train to failure with bad form.';
/** Solo sessions are labelled as this everywhere (never XP). */
export const PRACTICE_LABEL = 'Practice (self-reported)';

export type PlanExercise = {
  key: string;
  name: string;
  sets: number;
  /** Target range per set (reps, or seconds when unit is 'seconds'). Target reached = repsLow. */
  repsLow: number;
  repsHigh: number;
  /** Per side / per leg: the number is for each side. */
  perSide: boolean;
  unit: 'reps' | 'seconds';
  weighted: boolean;
  needsBar: boolean;
  /** One-line form tip (general guidance). */
  tip: string;
  /** Picture from the owner (later). None = a neutral icon. */
  image?: string;
  /** A different low target per set (e.g. a wall sit: 1 min, then 2 min). Overrides repsLow for that set. */
  setTargets?: readonly number[];
  /** What to do instead without the equipment. */
  alt?: string;
};

export type LevelDay = { day: PlanDayNo; title: string; exercises: readonly PlanExercise[] };
export type LevelPlan = { level: PlanLevel; days: readonly [LevelDay, LevelDay, LevelDay] };

type Opt = Partial<Pick<PlanExercise, 'perSide' | 'weighted' | 'needsBar' | 'setTargets' | 'alt' | 'image'>>;
const reps = (key: string, name: string, sets: number, low: number, high: number, tip: string, o: Opt = {}): PlanExercise =>
  ({ key, name, sets, repsLow: low, repsHigh: high, perSide: false, unit: 'reps', weighted: false, needsBar: false, tip, ...o });
const secs = (key: string, name: string, sets: number, low: number, high: number, tip: string, o: Opt = {}): PlanExercise =>
  ({ ...reps(key, name, sets, low, high, tip, o), unit: 'seconds' });

/** Warm-up for every level and day. Not counted for level-up. 30 seconds is the owner's choice. */
export const WARM_UP: PlanExercise = secs('jumping_jacks_warmup', 'Jumping jacks (warm-up)', 1, 30, 30, 'Land softly on the balls of your feet; arms all the way up.');

const T = {
  pushup: 'Body in one straight line, chest close to the floor, elbows about 45° from your body.',
  kneePushup: 'Straight line from knees to head; lower your chest, not your hips.',
  incline: 'Hands on a sturdy table or bench; body straight, chest to the edge.',
  decline: 'Feet on a chair or bed, hands on the floor; keep your hips from sagging.',
  wide: 'Hands wider than your shoulders; lower slowly with your body straight.',
  archer: 'Lower toward one hand while the other arm stays nearly straight; switch sides.',
  curl: 'Elbows stay at your sides; lift slowly, lower slowly, no swinging.',
  wrist: 'Forearms on your thighs, only your wrists move; slow and controlled.',
  reverseCurl: 'Palms facing down; elbows at your sides, no swinging.',
  deadHang: 'Hang from the bar with straight arms, shoulders pulled slightly down, breathe.',
  frontRaise: 'Arms straight, lift to shoulder height in front of you, lower slowly.',
  lateralRaise: 'Lift your arms out to the sides to shoulder height, slight bend in the elbows.',
  pikeHold: 'Hips high, arms straight, push the floor away; keep your head between your arms.',
  pikePushup: 'Hips high, lower the top of your head toward the floor between your hands.',
  pullup: 'Start from straight arms, pull your chest toward the bar, lower all the way down.',
  chinup: 'Palms facing you; chin over the bar, lower with control.',
  austrian: 'Under a sturdy low bar or table edge, body straight; pull your chest to it.',
  squat: 'Feet shoulder-width, sit back and down, knees follow your toes, chest up.',
  calf: 'Rise high onto your toes, pause, lower your heels slowly.',
  wallSit: 'Back flat on the wall, knees at about 90°, thighs level with the floor.',
  plank: 'Elbows under shoulders, body in one straight line, squeeze your belly and glutes.',
  hollow: 'On your back, press your lower back into the floor; lift your shoulders and straight legs. Back lifts? Raise your legs higher.',
  jacks: 'Land softly on the balls of your feet; arms all the way up.',
  legRaise: 'Lower back pressed down; lift your legs slowly, lower without touching the floor.',
  twist: 'Lean back slightly, feet up or down; turn your shoulders, not just your arms.',
  bulgarian: 'Back foot on a chair; lower straight down, front knee over the foot.',
  superman: 'Lie on your belly, lift your chest, arms and legs a little and hold. Look at the floor; keep it small, no jerking.',
  hangingLegRaise: 'Hang still, lift your knees or straight legs without swinging.',
};

// Without a bar the day must still be possible, or the level could never be passed. Self-reported like every set.
const NO_BAR_BACK = { needsBar: true, alt: 'No bar: do superman raises instead (lie on your belly, lift chest and arms, lower slowly) for the same number.' };

const BEGINNER: LevelPlan = {
  level: 'beginner',
  days: [
    { day: 1, title: 'Chest & biceps', exercises: [
      reps('knee_pushup', 'Knee push-up', 2, 15, 15, T.kneePushup),
      reps('pushup', 'Push-up', 2, 7, 8, T.pushup),
      reps('incline_pushup', 'Incline push-up', 2, 10, 10, T.incline),
      reps('bag_biceps_curl', 'Biceps curl with a bag', 2, 15, 17, T.curl, { weighted: true }),
    ] },
    { day: 2, title: 'Back & shoulders', exercises: [
      secs('dead_hang', 'Dead hang', 2, 30, 45, T.deadHang, { needsBar: true, alt: 'No bar: hold a light backpack in front of your thighs with straight arms for the same seconds. Stand tall, shoulders down.' }),
      secs('superman_hold', 'Superman hold', 2, 15, 20, T.superman),
      reps('front_raise', 'Front raise', 2, 15, 20, T.frontRaise),
      reps('lateral_raise', 'Lateral raise', 2, 15, 20, T.lateralRaise),
      // [CONFIRM: the notebook shows "2 x ?" for the pike hold; 20 s is our placeholder.]
      secs('pike_hold', 'Pike hold', 2, 20, 20, T.pikeHold),
    ] },
    { day: 3, title: 'Legs & core', exercises: [
      reps('squat', 'Squat', 2, 20, 20, T.squat),
      reps('calf_raise', 'Calf raise', 2, 17, 18, T.calf),
      secs('wall_sit', 'Wall sit', 2, 30, 30, T.wallSit),
      secs('plank', 'Plank', 2, 30, 45, T.plank),
    ] },
  ],
};

const INTERMEDIATE: LevelPlan = {
  level: 'intermediate',
  days: [
    { day: 1, title: 'Chest & biceps', exercises: [
      reps('pushup', 'Push-up', 2, 20, 20, T.pushup),
      reps('decline_pushup', 'Decline push-up', 2, 15, 15, T.decline),
      reps('wide_pushup', 'Wide push-up', 2, 15, 15, T.wide),
      reps('weighted_biceps_curl', 'Weighted biceps curl', 2, 30, 30, T.curl, { weighted: true }),
      reps('wrist_curl', 'Wrist curl', 2, 25, 25, T.wrist),
      reps('reverse_curl', 'Reverse curl', 2, 10, 15, T.reverseCurl),
    ] },
    { day: 2, title: 'Back & shoulders', exercises: [
      reps('wide_pullup', 'Wide pull-up', 2, 7, 8, T.pullup, NO_BAR_BACK),
      reps('chinup', 'Chin-up', 2, 10, 10, T.chinup, NO_BAR_BACK),
      reps('austrian_pullup', 'Australian pull-up', 2, 7, 8, T.austrian, NO_BAR_BACK),
      reps('lateral_raise', 'Lateral raise', 2, 20, 20, T.lateralRaise),
      reps('front_raise', 'Front raise', 2, 20, 20, T.frontRaise),
      reps('pike_pushup', 'Pike push-up', 2, 15, 15, T.pikePushup),
    ] },
    { day: 3, title: 'Legs & core', exercises: [
      // [CONFIRM: 30 reps for the weighted squat and the weighted calf raise.]
      reps('weighted_squat', 'Weighted squat', 2, 30, 30, T.squat, { weighted: true }),
      reps('weighted_calf_raise', 'Weighted calf raise', 2, 30, 30, T.calf, { weighted: true }),
      // Its own key: 'jumping_jacks' in older saved sessions holds reps, not seconds.
      secs('jumping_jacks_timed', 'Jumping jacks (no bag)', 2, 30, 30, T.jacks),
      secs('wall_sit', 'Wall sit', 2, 60, 120, T.wallSit, { setTargets: [60, 120] }),
      reps('leg_raise', 'Leg raise', 2, 20, 20, T.legRaise),
      // [CONFIRM: the plank's 2nd set (1 min assumed for both).]
      secs('plank', 'Plank', 2, 60, 60, T.plank),
      reps('russian_twist', 'Russian twist', 2, 30, 30, T.twist),
    ] },
  ],
};

const ADVANCED: LevelPlan = {
  level: 'advanced',
  days: [
    { day: 1, title: 'Chest & biceps', exercises: [
      reps('archer_pushup', 'Archer push-up', 3, 6, 6, T.archer, { perSide: true }),
      reps('weighted_pushup', 'Weighted push-up', 3, 15, 15, T.pushup, { weighted: true }),
      reps('weighted_decline_pushup', 'Weighted decline push-up', 3, 12, 12, T.decline, { weighted: true }),
      reps('weighted_bag_curl', 'Weighted bag curl', 3, 15, 15, T.curl, { weighted: true }),
      reps('reverse_curl', 'Reverse curl', 2, 12, 12, T.reverseCurl),
    ] },
    { day: 2, title: 'Back & shoulders', exercises: [
      reps('weighted_pullup', 'Weighted pull-up', 3, 6, 6, T.pullup, { weighted: true, ...NO_BAR_BACK }),
      reps('weighted_chinup', 'Weighted chin-up', 3, 8, 8, T.chinup, { weighted: true, ...NO_BAR_BACK }),
      reps('weighted_austrian_pullup', 'Weighted Australian pull-up', 3, 10, 10, T.austrian, { weighted: true, ...NO_BAR_BACK }),
      reps('weighted_lateral_raise', 'Weighted lateral raise', 3, 15, 15, T.lateralRaise, { weighted: true }),
      reps('weighted_front_raise', 'Weighted front raise', 3, 15, 15, T.frontRaise, { weighted: true }),
      reps('elevated_pike_pushup', 'Elevated pike push-up (feet on a chair)', 3, 10, 10, T.pikePushup),
    ] },
    { day: 3, title: 'Legs & core', exercises: [
      reps('weighted_squat', 'Weighted squat', 3, 25, 25, T.squat, { weighted: true }),
      reps('bulgarian_split_squat', 'Bulgarian split squat with a bag', 3, 10, 10, T.bulgarian, { weighted: true, perSide: true }),
      reps('single_leg_calf_raise', 'Single-leg calf raise (weighted)', 3, 15, 15, T.calf, { weighted: true, perSide: true }),
      secs('weighted_wall_sit', 'Weighted wall sit', 3, 90, 90, T.wallSit, { weighted: true }),
      reps('hanging_leg_raise', 'Hanging leg raise', 3, 12, 12, T.hangingLegRaise, { needsBar: true, alt: 'No bar: do lying leg raises instead.' }),
      secs('weighted_plank', 'Weighted plank', 3, 60, 60, T.plank, { weighted: true }),
      secs('hollow_body_hold', 'Hollow body hold', 3, 30, 30, T.hollow),
      reps('weighted_russian_twist', 'Weighted Russian twist', 3, 30, 30, T.twist, { weighted: true }),
    ] },
  ],
};

export const LEVEL_PLANS: Record<PlanLevel, LevelPlan> = { beginner: BEGINNER, intermediate: INTERMEDIATE, advanced: ADVANCED };

export const planDay = (level: PlanLevel, day: PlanDayNo): LevelDay => LEVEL_PLANS[level].days[day - 1];
export const nextDayAfter = (day: PlanDayNo): PlanDayNo => (day === 3 ? 1 : ((day + 1) as PlanDayNo));
export const nextLevel = (level: PlanLevel): PlanLevel | null => PLAN_LEVELS[PLAN_LEVELS.indexOf(level) + 1] ?? null;
export const isPlanLevel = (v: unknown): v is PlanLevel => typeof v === 'string' && (PLAN_LEVELS as readonly string[]).includes(v);
export const isPlanDay = (v: unknown): v is PlanDayNo => v === 1 || v === 2 || v === 3;

/** The low target of one set (what counts as "met"). */
export const setTarget = (ex: PlanExercise, set: number) => ex.setTargets?.[set] ?? ex.repsLow;
/** Safety copy shown with this exercise (weighted), or on every exercise of an Advanced day. */
export const needsWeightSafety = (level: PlanLevel, ex: PlanExercise) => ex.weighted || level === 'advanced';

const dur = (s: number) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);
/** "2 x 15", "2 x 15-17", "2 x 30-45 s", "3 x 6 per side", "2 sets: 1 min, then 2 min". */
export function targetText(ex: PlanExercise): string {
  const side = ex.perSide ? (/squat|calf/.test(ex.key) ? ' per leg' : ' per side') : '';
  if (ex.setTargets && new Set(ex.setTargets).size > 1) {
    const parts = ex.setTargets.map((v) => (ex.unit === 'seconds' ? dur(v) : String(v)));
    return `${ex.sets} sets: ${parts.slice(0, -1).join(', ')}, then ${parts.at(-1)}${side}`;
  }
  const amount = ex.unit === 'seconds'
    ? (ex.repsLow === ex.repsHigh ? dur(ex.repsLow) : ex.repsHigh < 60 ? `${ex.repsLow}-${ex.repsHigh} s` : `${dur(ex.repsLow)}-${dur(ex.repsHigh)}`)
    : ex.repsLow === ex.repsHigh ? String(ex.repsLow) : `${ex.repsLow}-${ex.repsHigh}`;
  return `${ex.sets} x ${amount}${side}`;
}

/** Results of one session: exercise key -> amount per set (null = set not done). */
export type PlanResults = Record<string, readonly (number | null)[]>;

/** Did this exercise reach the low end of its target in every set? */
export function exerciseMet(ex: PlanExercise, done: readonly (number | null)[] | undefined): boolean {
  if (!done) return false;
  for (let i = 0; i < ex.sets; i++) {
    const v = done[i];
    if (v === null || v === undefined || !Number.isFinite(v) || v < setTarget(ex, i)) return false;
  }
  return true;
}

/** What the ticked sets add up to: a set without a tick = not done, a tick without a typed number = the target. */
export const tickedResults = (day: LevelDay, sets: PlanResults, checks: Record<string, readonly boolean[]>): PlanResults =>
  Object.fromEntries(day.exercises.map((ex) =>
    [ex.key, Array.from({ length: ex.sets }, (_, i) => (checks[ex.key]?.[i] ? sets[ex.key]?.[i] ?? setTarget(ex, i) : null))]));

/** Reps of the day's finished sets. Seconds and the warm-up are left out; per-side sets count the number entered. */
export const repsDone = (day: LevelDay, results: PlanResults): number =>
  day.exercises.filter((ex) => ex.unit === 'reps').reduce((sum, ex) => sum + (results[ex.key] ?? []).slice(0, ex.sets).reduce<number>((t, v) => t + (v !== null && Number.isFinite(v) ? v : 0), 0), 0);

/** The workout counts for the next level. */
export const goalMet = (day: LevelDay, results: PlanResults) => repsDone(day, results) > LEVEL_UP_REPS;

/** The level-up rule in one plain sentence. */
export const levelUpText = (to: PlanLevel) => `Do more than ${LEVEL_UP_REPS} reps in each workout, ${LEVEL_UP_STREAK} workouts in a row, to reach ${PLAN_LEVEL_NAME[to]}.`;

/** 3, 2, 1, then the seconds. */
export const COUNTDOWN_S = 3;
/** Where a timed set stops by itself: the top of its target. */
export const timerGoal = (ex: PlanExercise, set: number) => ex.setTargets?.[set] ?? ex.repsHigh;
/** A set timer `ms` after Start: the 3-2-1 number (null once it runs), the seconds done (never past the goal), and whether it is over. */
export function setTimer(ms: number, goal: number): { count: number | null; secs: number; done: boolean } {
  const run = Math.max(0, ms) - COUNTDOWN_S * 1000;
  if (run < 0) return { count: Math.ceil(-run / 1000), secs: 0, done: false };
  const secs = Math.min(goal, Math.floor(run / 1000));
  return { count: null, secs, done: secs >= goal };
}

export type LevelState = { level: PlanLevel; nextDay: PlanDayNo; hitStreak: number };
export const INITIAL_PLAN: LevelState = { level: 'beginner', nextDay: 1, hitStreak: 0 };

/**
 * After a finished session. The day always moves on. It counts (goalMet): one more in a row; LEVEL_UP_STREAK in a row -> the
 * next level, starting again at Day 1 with the count at 0. Missed: the count goes back to 0, the level stays.
 * Advanced is the top: it stays Advanced (the count is kept, capped at LEVEL_UP_STREAK).
 */
export function applySession(s: LevelState, met: boolean): { state: LevelState; leveledUp: boolean } {
  const nextDay = nextDayAfter(s.nextDay);
  if (!met) return { state: { level: s.level, nextDay, hitStreak: 0 }, leveledUp: false };
  const hit = s.hitStreak + 1;
  const up = nextLevel(s.level);
  if (hit >= LEVEL_UP_STREAK && up) return { state: { level: up, nextDay: 1, hitStreak: 0 }, leveledUp: true };
  return { state: { level: s.level, nextDay, hitStreak: up ? hit : Math.min(hit, LEVEL_UP_STREAK) }, leveledUp: false };
}

/** The level being trained, where you stopped at the other levels, and the highest level you have earned. */
export type LevelProgress = { current: LevelState; parked: Partial<Record<PlanLevel, LevelState>>; unlocked: PlanLevel };
const fresh = (level: PlanLevel): LevelState => ({ level, nextDay: 1, hitStreak: 0 });
const higher = (a: PlanLevel, b: PlanLevel) => (PLAN_LEVELS.indexOf(a) >= PLAN_LEVELS.indexOf(b) ? a : b);

/** One level at a time, and an unlocked level stays unlocked. */
export const isUnlocked = (p: LevelProgress, level: PlanLevel) => PLAN_LEVELS.indexOf(level) <= PLAN_LEVELS.indexOf(p.unlocked);

/** What a locked level needs: `done` of LEVEL_UP_STREAK sessions at the level before it. `first`: that one is locked too. null = open. */
export function lockInfo(p: LevelProgress, level: PlanLevel): { from: PlanLevel; first: boolean; done: number } | null {
  if (isUnlocked(p, level)) return null;
  const from = PLAN_LEVELS[PLAN_LEVELS.indexOf(level) - 1];
  const at = p.current.level === from ? p.current : p.parked[from];
  const first = !isUnlocked(p, from);
  return { from, first, done: first ? 0 : Math.min(at?.hitStreak ?? 0, LEVEL_UP_STREAK) };
}

/** The highest level the finished sessions (oldest first) really earned: the level-up rule, replayed per level. */
export function earnedLevel(sessions: readonly { level: PlanLevel; goalMet: boolean }[]): PlanLevel {
  const run: Record<PlanLevel, number> = { beginner: 0, intermediate: 0, advanced: 0 };
  let top: PlanLevel = 'beginner';
  for (const s of sessions) {
    run[s.level] = s.goalMet ? run[s.level] + 1 : 0;
    const up = nextLevel(s.level);
    if (up && run[s.level] >= LEVEL_UP_STREAK) top = higher(top, up);
  }
  return top;
}

/** Trains another level. The one you leave is kept, and a level you trained before continues where it stopped. A locked level never opens. */
export function switchLevel(p: LevelProgress, level: PlanLevel): LevelProgress {
  if (level === p.current.level || !isUnlocked(p, level)) return p;
  return { ...p, current: p.parked[level] ?? fresh(level), parked: { ...p.parked, [p.current.level]: p.current } };
}

/** applySession, keeping the other levels: levelling up unlocks the next level and continues saved progress there if there is some. */
export function finishAtLevel(p: LevelProgress, met: boolean): { progress: LevelProgress; leveledUp: boolean } {
  const { state, leveledUp } = applySession(p.current, met);
  if (!leveledUp) return { progress: { ...p, current: state }, leveledUp };
  const done = p.current.level;
  return { progress: { current: p.parked[state.level] ?? state, parked: { ...p.parked, [done]: fresh(done) }, unlocked: higher(p.unlocked, state.level) }, leveledUp };
}

/**
 * Reads the stored progress. Nothing saved yet = Beginner. `unlocked` = the stored highest level; `earned` = what the
 * saved sessions prove (phones from before the lock have no stored level). Someone on a level they never earned goes
 * back to the highest one they did; their place in the locked level is kept for later. Broken data never throws.
 */
export function parseLevelProgress(current: unknown, parked: unknown, unlocked: unknown = null, earned: PlanLevel = 'beginner'): LevelProgress {
  const o = (parked && typeof parked === 'object' ? parked : {}) as Record<string, unknown>;
  const kept: LevelProgress['parked'] = {};
  for (const l of PLAN_LEVELS) if (o[l] && typeof o[l] === 'object') kept[l] = { ...parsePlanState(o[l]), level: l };
  const top = higher(isPlanLevel(unlocked) ? unlocked : 'beginner', earned);
  const p: LevelProgress = { current: current ? parsePlanState(current) : kept[top] ?? fresh(top), parked: kept, unlocked: top };
  return isUnlocked(p, p.current.level) ? p : { current: kept[top] ?? fresh(top), parked: { ...kept, [p.current.level]: p.current }, unlocked: top };
}

/** "2 of 3 workouts done for Intermediate", or "Top level" for Advanced. */
export function progressText(s: LevelState): string {
  const up = nextLevel(s.level);
  return up ? `${Math.min(s.hitStreak, LEVEL_UP_STREAK)} of ${LEVEL_UP_STREAK} workouts done for ${PLAN_LEVEL_NAME[up]}` : 'Top level';
}

/** Reads a stored state; anything broken falls back to the start (never throws). */
export function parsePlanState(v: unknown): LevelState {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const level = isPlanLevel(o.level) ? o.level : INITIAL_PLAN.level;
  const nextDay = isPlanDay(o.nextDay) ? o.nextDay : INITIAL_PLAN.nextDay;
  const hit = typeof o.hitStreak === 'number' && Number.isInteger(o.hitStreak) && o.hitStreak >= 0 ? o.hitStreak : 0;
  return { level, nextDay, hitStreak: hit };
}

/** Keeps a stepper value inside 0..max for the unit (whole numbers). */
export const clampAmount = (unit: PlanExercise['unit'], v: number) =>
  Math.max(0, Math.min(unit === 'seconds' ? MAX_SECONDS : MAX_REPS, Math.round(Number.isFinite(v) ? v : 0)));

/**
 * Practice streak from the local dates ('YYYY-MM-DD') of finished solo sessions. The run goes on when no scheduled
 * workout was missed in between (Wednesday -> Monday), or when the gap is at most STREAK_GAP_DAYS. 0 once it is over.
 */
export function practiceStreak(dates: readonly string[], today: string): number {
  const days = [...new Set(dates)].filter((d) => d <= today).sort();
  if (!days.length || !keepsStreak(days.at(-1)!, today)) return 0;
  let n = 1;
  for (let i = days.length - 1; i > 0 && keepsStreak(days[i - 1], days[i]); i--) n++;
  return n;
}
const keepsStreak = (a: string, b: string) => daysBetween(a, b) <= STREAK_GAP_DAYS || !missedWorkout(a, b);
