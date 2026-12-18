// Practice bot for the Arena: a client-only opponent. No network, no battles row, no XP, no rank.
// Everything here is pure (random numbers come in as `rng`), so the phone decides the bot BEFORE the match starts
// and never looks at the player's live count.
import { MIN_REP_MS } from './referee/engine.ts';
import { EXERCISES } from './referee/exercises/index.ts';
import { LEVEL_PLANS, type PlanLevel } from './plan/levels.ts';
import { MATCH_CAMERA_EXERCISES, type MatchCameraExercise } from './referee/support/config.ts';

export type Rng = () => number;

/** Who you play. Today always a bot; real players will be added to this union later. */
export type Opponent = { kind: 'bot' };

/** Practice matches use the same 60 s limit a new battle starts with. */
export const BOT_MATCH_SECONDS = 60;
/** "Finding opponent..." lasts 3 to 6 seconds. */
export const FINDING_MIN_MS = 3000;
export const FINDING_MAX_MS = 6000;
/** A bot name is not used again within this many matches. */
export const BOT_NAME_MEMORY = 5;

export const BOT_LABEL = 'BOT';
export const BOT_RESULT_LINE = 'Practice match vs BOT - no rank or XP';
export const BOT_PRACTICE_NOTE = 'Practice match vs a BOT: no rank or XP. It stays on your phone; nothing is uploaded.';
export const BOT_CAMERA_COPY = 'Your camera counts your reps on your phone; no video is uploaded.';

/**
 * Made-up gamer-style names (Indian first names + a gym or game word). Not real people, not brands, no swearing.
 * Always shown with a BOT badge: a bot is never presented as a person.
 */
export const BOT_NAMES: readonly string[] = [
  'Aarav_Grind', 'Ishaan27', 'Kabir_Reps', 'Vihaan_OP', 'Advik_Flex', 'Reyansh99', 'Ayaan_Rush', 'Krish_Pulse',
  'Arjun_Beast', 'Dhruv_Core', 'Rudra_Fit', 'Shaurya_X', 'Atharv_Lift', 'Kian_Sprint', 'Neel_Hustle', 'Yash_Turbo',
  'Parth_Iron', 'Ved_Blaze', 'Aryan_Storm', 'Harsh_Squad', 'Kunal_XD', 'Rohan_Plank', 'Samar_Rep', 'Tejas_Max',
  'Varun_Clutch', 'Nikhil_Zen', 'Pranav_Gains', 'Aditya_Volt', 'Siddh_Push', 'Manav_Peak', 'Om_Thunder', 'Laksh_Ace',
  'Ananya_Fit', 'Diya_Rush', 'Ira_Pulse', 'Kavya_Reps', 'Meera_Flex', 'Myra_Core', 'Navya_Blaze', 'Saanvi_OP',
  'Tara_Grind', 'Riya_Storm', 'Zoya_Sprint', 'Aadhya_X', 'Anvi_Lift', 'Ishita_Max', 'Kiara_Volt', 'Pari_Hustle',
  'Sara_Iron', 'Tanvi_Peak', 'Nisha_Squad', 'Pooja_Zen', 'Sneha_Ace', 'Avni_Turbo', 'Gauri_Clutch', 'Jiya_Gains',
  'Mahi_Thunder', 'Reet_Beast', 'Simran_Rep', 'Trisha_Push',
];

export const findingDelayMs = (rng: Rng = Math.random) => Math.round(FINDING_MIN_MS + rng() * (FINDING_MAX_MS - FINDING_MIN_MS));

/** A bot name that is not one of the last BOT_NAME_MEMORY names (`recent`, newest last). */
export function pickBotName(recent: readonly string[], rng: Rng = Math.random): string {
  const avoid = new Set(recent.slice(-BOT_NAME_MEMORY));
  const pool = BOT_NAMES.filter((n) => !avoid.has(n));
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

/** `recent` with `name` added, trimmed to the names that still matter. */
export const rememberBotName = (recent: readonly string[], name: string) => [...recent, name].slice(-BOT_NAME_MEMORY);

/** Used only when there is no recent set and no plan target. Seconds for plank. */
export const BOT_DEFAULT_TARGET: Record<MatchCameraExercise, number> = { pushup: 10, squat: 15, pullup: 4, plank: 30 };

/** The low end of this exercise's target in a level plan (the first time it appears), or null. */
export function planTarget(exerciseId: string, level: PlanLevel = 'beginner'): number | null {
  for (const day of LEVEL_PLANS[level].days) {
    const ex = day.exercises.find((e) => e.key === exerciseId);
    if (ex) return ex.repsLow;
  }
  return null;
}

/** The player's recent sets of one exercise, kept on the phone. `holdS` is plank seconds (0 for reps). */
export type RecentSet = { valid: number; holdS: number };

const BOT_START_MS = 1500; // getting into position before the first rep
const BOT_END_SHARE = 0.92; // the last rep lands at about 92% of the match
const BOT_JITTER = 0.3; // each gap is the even gap +/- 30%

/** The most reps a human-like schedule can fit: every gap stays >= MIN_REP_MS even at the shortest jitter. */
export function maxBotReps(durationS: number): number {
  const span = durationS * 1000 * BOT_END_SHARE - BOT_START_MS;
  return Math.max(1, Math.floor(span / (MIN_REP_MS / (1 - BOT_JITTER))) + 1);
}

/**
 * The bot's target, fixed before the match: the player's most recent set of this exercise (plank: the best recent
 * hold in seconds), else the level-plan target, else a default; then +1 or +2. Capped by what fits in the match.
 */
export function botTarget(
  exerciseId: MatchCameraExercise,
  durationS: number,
  recent: readonly RecentSet[],
  opts: { level?: PlanLevel; rng?: Rng } = {},
): { target: number; from: 'recent' | 'plan' | 'default' } {
  const rng = opts.rng ?? Math.random;
  const hold = EXERCISES[exerciseId].kind === 'hold';
  const last = recent.length ? recent[recent.length - 1] : null;
  const fromRecent = hold
    ? Math.max(0, ...recent.map((r) => r.holdS))
    : last?.valid ?? 0;
  const plan = planTarget(exerciseId, opts.level);
  const [base, from] = fromRecent > 0 ? [fromRecent, 'recent' as const]
    : plan !== null ? [plan, 'plan' as const]
    : [BOT_DEFAULT_TARGET[exerciseId], 'default' as const];
  const plus = rng() < 0.5 ? 1 : 2;
  const cap = hold ? durationS : maxBotReps(durationS);
  return { target: Math.min(cap, Math.round(base) + plus), from };
}

/**
 * When the bot scores, in ms from the match start (one entry per rep, or per second of plank hold).
 * Reps: spread from ~1.5 s to ~92% of the match with jitter, every gap >= MIN_REP_MS, never more than `target`.
 * Plank: one tick a second after a short start delay; the hold ends at `target` seconds (never past the match end).
 */
export function botSchedule(exerciseId: MatchCameraExercise, target: number, durationS: number, rng: Rng = Math.random): number[] {
  const D = durationS * 1000;
  const n = Math.max(0, Math.floor(target));
  if (!n) return [];
  if (EXERCISES[exerciseId].kind === 'hold') {
    const holdMs = Math.min(n, durationS) * 1000;
    const start = Math.min(Math.round(1000 + rng() * 1500), D - holdMs);
    return Array.from({ length: Math.min(n, durationS) }, (_, k) => start + (k + 1) * 1000);
  }
  const first = BOT_START_MS + rng() * 1000;
  const last = D * (BOT_END_SHARE - 0.05 + rng() * 0.05);
  const raw = Array.from({ length: n - 1 }, () => 1 + (rng() * 2 - 1) * BOT_JITTER);
  const sum = raw.reduce((a, b) => a + b, 0);
  const out = [first];
  for (const g of raw) out.push(out[out.length - 1] + (sum ? (g / sum) * (last - first) : 0));
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + MIN_REP_MS); // human floor, always
  return out.map(Math.round).filter((t) => t <= D);
}

/** The bot's score at `elapsedMs`: reps done, or plank seconds held. Depends only on the fixed schedule. */
export const botScoreAt = (schedule: readonly number[], elapsedMs: number) => schedule.filter((t) => t <= elapsedMs).length;

/** Who won a practice match. Plank compares seconds held; everything else valid reps. */
export function botOutcome(you: number, bot: number): 'won' | 'lost' | 'draw' {
  return you > bot ? 'won' : you < bot ? 'lost' : 'draw';
}

/** The player's score in the same unit as the bot's: valid reps, or plank seconds (valid x secondsPerRep). */
export function playerScore(exerciseId: string, valid: number): number {
  const ex = EXERCISES[exerciseId];
  return ex?.kind === 'hold' ? valid * ex.secondsPerRep : valid;
}

export const isBotExercise = (id: unknown): id is MatchCameraExercise =>
  typeof id === 'string' && (MATCH_CAMERA_EXERCISES as readonly string[]).includes(id);
