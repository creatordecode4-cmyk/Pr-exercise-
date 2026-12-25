// Practice bot for the Arena: a client-only opponent. No network, no battles row, no XP, no rank.
// Everything here is pure (random numbers come in as `rng`), so the phone decides the bot BEFORE the match starts
// and never looks at the player's live count.
import { MIN_REP_MS } from './referee/engine.ts';
import { EXERCISES } from './referee/exercises/index.ts';
import type { PlanLevel } from './plan/levels.ts';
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

/** How hard the practice BOT pushes. Picked on the Arena start screen; Hard by default. */
export type BotDifficulty = 'easy' | 'normal' | 'hard' | 'insane';
export const BOT_DIFFICULTIES: readonly BotDifficulty[] = ['easy', 'normal', 'hard', 'insane'];
export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'hard';
export const BOT_DIFFICULTY_LABEL: Record<BotDifficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard', insane: 'Insane' };

/**
 * On top of the base (your recent best, never below the level baseline): a random bonus in [lo, hi], and at least
 * base x mult. Small bases get the bonus (+3..5 on Hard), big ones the ratio (x1.15 on Hard), so it stays a race.
 */
export const BOT_DIFFICULTY: Record<BotDifficulty, { lo: number; hi: number; mult: number }> = {
  easy: { lo: 0, hi: 0, mult: 1 },
  normal: { lo: 1, hi: 2, mult: 1 },
  hard: { lo: 3, hi: 5, mult: 1.15 },
  insane: { lo: 6, hi: 9, mult: 1.3 },
};

/** What the bot can play. Push-up is not offered (MATCH_CAMERA_EXERCISES); its numbers stay so it can come back. */
export type BotExercise = MatchCameraExercise | 'pushup';
/**
 * The bot's floor with no history (the first match), for a Beginner: reps in a 60 s match, plank seconds. Higher
 * levels (from the Train tab) scale it by BOT_LEVEL_FACTOR. The bot never ends below this (unless the match is too
 * short to fit it: then it fills the match).
 */
export const BOT_BASELINE: Record<BotExercise, number> = { pushup: 15, squat: 25, pullup: 5, plank: 45 };
export const BOT_LEVEL_FACTOR: Record<PlanLevel, number> = { beginner: 1, intermediate: 1.3, advanced: 1.6 };

/** The level baseline for this exercise and level (rounded). */
export const botBaseline = (exerciseId: BotExercise, level: PlanLevel = 'beginner') =>
  Math.round(BOT_BASELINE[exerciseId] * BOT_LEVEL_FACTOR[level]);

/** The player's recent sets of one exercise, kept on the phone. `holdS` is plank seconds (0 for reps). */
export type RecentSet = { valid: number; holdS: number };

const BOT_START_MS = 1500; // getting into position before the first rep
const BOT_END_SHARE = 0.92; // the last rep lands by about 92% of the match
const BOT_JITTER = 0.3; // room kept for pacing: every average gap is at least MIN_REP_MS / (1 - BOT_JITTER)
const BOT_GAP_JITTER = 0.12; // each gap +/- 12% on top of the pacing curve
const BOT_SURGE_MAX = 0.6; // pacing curve strength: 0 = steady, 0.6 = fast start, slow middle, sprint finish

/** The most reps a human-like schedule can fit: every gap stays >= MIN_REP_MS even at the shortest jitter. */
export function maxBotReps(durationS: number): number {
  const span = durationS * 1000 * BOT_END_SHARE - BOT_START_MS;
  return Math.max(1, Math.floor(span / (MIN_REP_MS / (1 - BOT_JITTER))) + 1);
}

/**
 * The bot's target, fixed before the match: max(your recent best of this exercise, the level baseline), then the
 * difficulty on top (BOT_DIFFICULTY). Capped by what fits in the match. `from` says which one was the base.
 */
export function botTarget(
  exerciseId: BotExercise,
  durationS: number,
  recent: readonly RecentSet[],
  opts: { level?: PlanLevel; difficulty?: BotDifficulty; rng?: Rng } = {},
): { target: number; from: 'recent' | 'baseline'; baseline: number } {
  const rng = opts.rng ?? Math.random;
  const hold = EXERCISES[exerciseId].kind === 'hold';
  const best = Math.max(0, ...recent.map((r) => (hold ? r.holdS : r.valid)).filter((v) => Number.isFinite(v)));
  const baseline = botBaseline(exerciseId, opts.level);
  const [base, from] = best > baseline ? [Math.round(best), 'recent' as const] : [baseline, 'baseline' as const];
  const d = BOT_DIFFICULTY[opts.difficulty ?? DEFAULT_BOT_DIFFICULTY];
  const bonus = d.lo + Math.min(d.hi - d.lo, Math.floor(rng() * (d.hi - d.lo + 1)));
  const cap = hold ? durationS : maxBotReps(durationS);
  return { target: Math.min(cap, Math.max(base + bonus, Math.round(base * d.mult))), from, baseline };
}

/**
 * When the bot scores, in ms from the match start (one entry per rep, or per second of plank hold). Fixed before the
 * match from `rng` (seed it for a repeatable match); it never looks at the player's live count.
 * Reps: from ~1.5 s to ~92% of the match, exactly `target` of them (when they fit: maxBotReps), every gap >=
 * MIN_REP_MS. The pacing curve varies per match: sometimes steady, sometimes a fast start, a slower middle and a
 * sprint at the end, so the lead can change hands.
 * Plank: one tick a second after a short start delay; the hold ends at `target` seconds (never past the match end).
 */
export function botSchedule(exerciseId: BotExercise, target: number, durationS: number, rng: Rng = Math.random): number[] {
  const D = durationS * 1000;
  const n = Math.max(0, Math.floor(target));
  if (!n) return [];
  if (EXERCISES[exerciseId].kind === 'hold') {
    const holdMs = Math.min(n, durationS) * 1000;
    const start = Math.max(0, Math.min(Math.round(1000 + rng() * 1500), D - holdMs));
    return Array.from({ length: Math.min(n, durationS) }, (_, k) => start + (k + 1) * 1000);
  }
  const limit = D * BOT_END_SHARE;
  const first = BOT_START_MS + rng() * 1000;
  const last = D * (BOT_END_SHARE - 0.05 + rng() * 0.05);
  // Pacing: g(u) = u - a sin(2 pi u) / (2 pi). Its slope 1 - a cos(2 pi u) is small at both ends (reps close
  // together: a fast start and a sprint finish) and large in the middle (a slower patch).
  const a = rng() < 0.25 ? 0 : BOT_SURGE_MAX * (0.4 + 0.6 * rng());
  const g = (u: number) => u - (a * Math.sin(2 * Math.PI * u)) / (2 * Math.PI);
  const gaps = Array.from({ length: n - 1 }, (_, i) => (g((i + 1) / (n - 1)) - g(i / (n - 1))) * (1 + (rng() * 2 - 1) * BOT_GAP_JITTER));
  const sum = gaps.reduce((x, y) => x + y, 0);
  const out = [first];
  for (const gap of gaps) out.push(out[out.length - 1] + (sum ? (gap / sum) * (last - first) : 0));
  // Human floor: every gap >= MIN_REP_MS. Then back from the limit, so the last rep is in time and none are lost.
  for (let i = 1; i < n; i++) out[i] = Math.max(out[i], out[i - 1] + MIN_REP_MS);
  out[n - 1] = Math.min(out[n - 1], limit);
  for (let i = n - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] - MIN_REP_MS);
  return out.map((t) => Math.max(0, Math.round(t))).filter((t) => t <= D);
}

/** A small seeded random source (mulberry32): the same seed gives the same bot. */
export function seededRng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seconds left in the final countdown (the last FINAL_COUNTDOWN_S), else null. */
export const FINAL_COUNTDOWN_S = 10;
export function finalCountdown(elapsedMs: number, durationS: number): number | null {
  const left = Math.ceil((durationS * 1000 - elapsedMs) / 1000);
  return left > 0 && left <= FINAL_COUNTDOWN_S ? left : null;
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
