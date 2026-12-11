import type { Exercise } from '../types.ts';
import { pushup } from './pushup.ts';
import { diamondPushup } from './diamond_pushup.ts';
import { pullup } from './pullup.ts';
import { squat } from './squat.ts';
import { plank } from './plank.ts';
import { reverseLunge } from './reverse_lunge.ts';

/** Keyed by the exercises.id values seeded in supabase/migrations. */
export const EXERCISES: Record<string, Exercise> = {
  pushup,
  diamond_pushup: diamondPushup,
  pullup,
  squat,
  plank,
  reverse_lunge: reverseLunge,
};

export { pushup, diamondPushup, pullup, squat, plank, reverseLunge };
