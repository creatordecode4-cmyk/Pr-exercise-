// Rank maths. Pure functions only: no I/O, no database, no clock.

export const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Legend'] as const;
/** Within a tier, III is the entry division and I is the top (like most ranked games). */
export const DIVISIONS = ['III', 'II', 'I'] as const;
export type Tier = (typeof TIERS)[number];
export type Division = (typeof DIVISIONS)[number];

/** XP needed to clear ONE division of each tier. Gold II spans 2,400 to 3,000 XP. */
const DIVISION_COST: Record<Tier, number> = {
  Bronze: 250,
  Silver: 350,
  Gold: 600,
  Platinum: 900,
  Diamond: 1300,
  Legend: 2000,
};

/** Start XP of each of the 18 steps (Bronze III = step 0 ... Legend I = step 17). */
export const STEP_START: readonly number[] = (() => {
  const out: number[] = [];
  let xp = 0;
  for (const tier of TIERS) {
    for (let d = 0; d < DIVISIONS.length; d++) {
      out.push(xp);
      xp += DIVISION_COST[tier];
    }
  }
  return out;
})();

export type Rank = {
  tier: Tier;
  division: Division;
  /** 0 (Bronze III) .. 17 (Legend I). Used for tier gaps in battles. */
  step: number;
  label: string;
  xp: number;
  /** XP where this division starts. */
  floor: number;
  /** XP where the next division starts; null at Legend I (top). */
  next: number | null;
};

const safeXp = (xp: number) => (Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0);

export function rankFromXp(rawXp: number): Rank {
  const xp = safeXp(rawXp);
  let step = 0;
  while (step + 1 < STEP_START.length && xp >= STEP_START[step + 1]) step++;
  const tier = TIERS[Math.floor(step / DIVISIONS.length)];
  const division = DIVISIONS[step % DIVISIONS.length];
  return {
    tier,
    division,
    step,
    label: `${tier} ${division}`,
    xp,
    floor: STEP_START[step],
    next: step + 1 < STEP_START.length ? STEP_START[step + 1] : null,
  };
}

// ---- Rep XP ----

/** XP for one perfect (form 1.0) valid rep. */
export const BASE_REP_XP = 10;

export type RepResult = { valid: boolean; formScore: number };

/** Valid rep: BASE x form (clamped 0..1). Flagged rep: 0. */
export function repXp(rep: RepResult): number {
  if (!rep.valid || !Number.isFinite(rep.formScore)) return 0;
  return BASE_REP_XP * Math.min(1, Math.max(0, rep.formScore));
}

/** Total XP for a set, rounded once at the end so partial-form reps aren't lost to rounding. */
export function sessionXp(reps: readonly RepResult[]): number {
  return Math.round(reps.reduce((sum, r) => sum + repXp(r), 0));
}

// ---- Overall rank ----

/**
 * Overall rank = sum of XP across all exercises, ranked on the same table.
 * Shortcut: one shared table means overall climbs faster than any single exercise.
 * Revisit once real players exist and we can see the XP distribution.
 */
export function overallRank(perExerciseXp: readonly number[]): Rank {
  return rankFromXp(perExerciseXp.reduce((sum, xp) => sum + safeXp(xp), 0));
}

// ---- 1v1 battles ----

export const BATTLE_WIN_XP = 120;
export const BATTLE_LOSS_XP = 30;
/** Max +/- share of base XP the tier gap can move (0.2 = 20%). Keeps the adjustment small. */
export const BATTLE_MAX_SWING = 0.2;
/** Steps (divisions) of gap that make a player about 10x favourite, as in ELO's 400 points. */
const STEPS_PER_10X = 6;

/**
 * Elo-style expected win chance for the winner, from the gap in rank steps.
 * Equal ranks: 0.5. Winner far above: close to 1. Winner far below (upset): close to 0.
 */
export function expectedWin(winnerStep: number, loserStep: number): number {
  return 1 / (1 + 10 ** ((loserStep - winnerStep) / STEPS_PER_10X));
}

/**
 * Battle XP. An upset (lower-ranked winner) earns the winner more and the loser less.
 * A favourite winning earns the winner less and gives the beaten underdog a bit more.
 * Both are always within BATTLE_MAX_SWING of the base.
 */
export function battleXp(winnerStep: number, loserStep: number): { winner: number; loser: number } {
  const surprise = 0.5 - expectedWin(winnerStep, loserStep); // -0.5..0.5, positive = upset
  const swing = 2 * BATTLE_MAX_SWING * surprise; // -MAX..MAX
  return {
    winner: Math.round(BATTLE_WIN_XP * (1 + swing)),
    loser: Math.round(BATTLE_LOSS_XP * (1 - swing)),
  };
}
