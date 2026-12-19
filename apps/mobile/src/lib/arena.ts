// Arena: "Start 1v1 Battle" -> find an opponent -> play. Today the opponent is always a practice BOT that lives
// only on this phone: no network, no battles row, no XP, no rank. The bot's target and timing are fixed here,
// BEFORE the match starts, from your own recent sets; the referee never shows it your live count.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  BOT_MATCH_SECONDS, botSchedule, botTarget, findingDelayMs, pickBotName, rememberBotName,
  type MatchCameraExercise, type Opponent,
} from '@pr/core';
import { recentSets } from './sets';

/**
 * MATCHMAKING HOOK. Returns who you play. Today: always `{ kind: 'bot' }` after the "Finding opponent..." wait.
 * A later PR adds real players here (and only here); the Arena screen already handles whatever this returns.
 */
export async function findOpponent(): Promise<Opponent> {
  await new Promise((r) => setTimeout(r, findingDelayMs()));
  return { kind: 'bot' };
}

export type BotMatch = {
  exerciseId: MatchCameraExercise;
  seconds: number;
  name: string;
  /** Fixed before the match: reps, or plank seconds. */
  target: number;
  /** ms from the match start at which the bot scores (one per rep / per second of hold). */
  schedule: number[];
};

/** `tap`: played without the camera (the player tapped their own count). Practice only, like every bot match. */
export type BotResult = { match: BotMatch; you: number; bot: number; tap?: boolean };

const NAMES_KEY = 'pr.botNames.v1';
let lastNames: string[] = [];

/** Builds the bot for one match from your recent sets on this phone (else the level plan, else a default). */
export async function prepareBotMatch(exerciseId: MatchCameraExercise): Promise<BotMatch> {
  const seconds = BOT_MATCH_SECONDS;
  const [recent, stored] = await Promise.all([recentSets(exerciseId), readNames()]);
  // If the phone's storage can't be read, fall back to this run's own memory, so the name still never repeats.
  const names = stored.length ? stored : lastNames;
  const name = pickBotName(names);
  lastNames = rememberBotName(names, name);
  await AsyncStorage.setItem(NAMES_KEY, JSON.stringify(lastNames)).catch(() => {});
  const { target } = botTarget(exerciseId, seconds, recent);
  return { exerciseId, seconds, name, target, schedule: botSchedule(exerciseId, target, seconds) };
}

async function readNames(): Promise<string[]> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(NAMES_KEY)) ?? '[]');
    return Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

// The match in play and its result live in memory, like the last solo set (lib/sets getLastSet).
let current: BotMatch | null = null;
let result: BotResult | null = null;
export const getBotMatch = () => current;
export const setBotMatch = (m: BotMatch | null) => { current = m; };
export const getBotResult = () => result;
export const setBotResult = (r: BotResult | null) => { result = r; };
