import type { Exercise } from '../types.ts';
import { pushup } from './pushup.ts';
import { diamondPushup } from './diamond_pushup.ts';
import { pullup } from './pullup.ts';
import { squat } from './squat.ts';
import { plank } from './plank.ts';
import { reverseLunge } from './reverse_lunge.ts';
import { dip } from './dip.ts';
import { declinePushup, inclinePushup, kneePushup, knucklePushup, pikePushup, wallPushup, widePushup } from './pushup_family.ts';

/** Keyed by the exercises.id values seeded in supabase/migrations. Battles and saved sets use ONLY these. */
export const EXERCISES: Record<string, Exercise> = {
  pushup,
  diamond_pushup: diamondPushup,
  pullup,
  squat,
  plank,
  reverse_lunge: reverseLunge,
};

/**
 * Every exercise the camera can judge: EXERCISES plus variants that are NOT in the database yet.
 * A set of a variant can be counted on screen but not saved (finish_session needs an exercises row).
 */
export const REFEREES: Record<string, Exercise> = {
  ...EXERCISES,
  wide_pushup: widePushup,
  knuckle_pushup: knucklePushup,
  knee_pushup: kneePushup,
  incline_pushup: inclinePushup,
  decline_pushup: declinePushup,
  wall_pushup: wallPushup,
  pike_pushup: pikePushup,
  dip,
};

export { pushup, diamondPushup, pullup, squat, plank, reverseLunge, dip };
export { FRONT_DEPTH_TIP, SQUAT_TOO_SHALLOW, SQUAT_PARTIAL_TIP } from './squat.ts';
export { widePushup, knucklePushup, kneePushup, inclinePushup, declinePushup, wallPushup, pikePushup, bodyLine } from './pushup_family.ts';
export { trackPushupAnyAngle, createViewTracker, ANY_ANGLE, pushupSupport, LEG_PARTS, LEGS_HIDDEN_TIP } from './pushup.ts';
