// Where to put the phone, per exercise. Shown before the camera starts. Pure data, shared with the phone app.
import type { Exercise } from './types.ts';

export type SetupGuide = {
  /** How to hold the phone. 'landscape': the screen asks to rotate when it is upright. */
  orientation: 'landscape' | 'any';
  /** Which picture to draw: lying on the floor (push-ups, plank) or standing. */
  posture: 'floor' | 'standing';
  /** Short steps, in order. */
  steps: string[];
  /** What the camera can't judge from here, said up front. null when nothing to add. */
  note: string | null;
};

/** Exercises done lying on the floor. Everything else is done standing (squat, lunge) or hanging (pull-up, dip). */
const FLOOR = new Set(['pushup', 'diamond_pushup', 'wide_pushup', 'knuckle_pushup', 'incline_pushup', 'decline_pushup', 'pike_pushup', 'plank']);

const LIGHT = 'Good light on you (a lamp or window in front of you, not behind), a plain background, nobody else in view';

export function setupGuide(ex: Exercise): SetupGuide {
  if (FLOOR.has(ex.id)) {
    return {
      orientation: 'landscape',
      posture: 'floor',
      steps: [
        'Turn the phone sideways (landscape)',
        'Stand it on the floor or a low step, leaning on something so it can’t slide, about 2 m away',
        ex.kind === 'hold' ? 'Hold your plank side-on: your side faces the phone' : 'Lie side-on to the phone: your side faces it, not your head',
        'Your whole body in the picture, head to feet, with a little space around you',
        LIGHT,
      ],
      note: ex.kind === 'hold' ? null : 'From the side the camera can’t see how wide your hands are, only depth, lockout and your body line.',
    };
  }
  return {
    orientation: 'any',
    posture: 'standing',
    steps: [
      'Stand the phone at about hip height, about 2.5 m away, leaning on something so it can’t slide',
      ex.id === 'squat' ? 'Stand side-on to the phone (best), or face it' : 'Stand side-on to the phone: your side faces it',
      'Your whole body in the picture, head to feet',
      LIGHT,
    ],
    note: ex.id === 'squat'
      ? 'Side-on gives the most exact depth. Facing the phone works too: depth is then estimated from how far your hips drop and your thighs fold toward the lens.'
      : null,
  };
}
