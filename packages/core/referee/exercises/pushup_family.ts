// Push-up variants for the camera referee. All are judged from a SIDE view, in 2D.
// Thresholds start from the standard push-up (tuned on SYNTHETIC data only) and are marked 'untuned'
// until checked on real recordings.
//
// What a side camera can NOT see, for any push-up: hand width or shape (wide, diamond, knuckle, archer),
// and elbows flaring out. Those are in the plane facing the camera. The UI says so instead of pretending.
import { angle } from '../geometry.ts';
import type { Fault, Measure, RepExercise } from '../types.ts';
import { pushup, pushupSupport } from './pushup.ts';

const CAMERA_FLOOR = 'Side view, phone on the floor about 2 m away, whole body in frame.';

/** Shoulder-hip-ankle angle. 180 = one straight line. Works at any body tilt (wall, incline, decline). */
export const bodyLine: Measure = (p) => {
  const s = p.side('shoulder'), h = p.side('hip'), a = p.side('ankle');
  return s && h && a ? angle(s, h, a) : null;
};

/** Tilt-proof "back not straight" check: used where the body is far from horizontal (wall push-up). */
const straightBody: Fault = {
  id: 'body_line', measure: bodyLine, stat: 'min', bad: 'below', warn: 165, fail: 150,
  message: 'Back not straight: keep one line from shoulders to heels',
  live: true, parts: ['shoulder', 'hip', 'knee', 'ankle'],
};

export const widePushup: RepExercise = {
  ...pushup, id: 'wide_pushup', name: 'Wide push-up', tuning: 'untuned', camera: CAMERA_FLOOR,
};

export const knucklePushup: RepExercise = {
  ...pushup, id: 'knuckle_pushup', name: 'Knuckle push-up', tuning: 'untuned', camera: CAMERA_FLOOR,
};

// Incline (hands on a bench) and decline (feet on a chair) tilt the body up to ~30°. The hip-line check
// measures the vertical gap to the shoulder-ankle line, which still works at that tilt. Elbow angles do
// not change with tilt.
export const inclinePushup: RepExercise = {
  ...pushup, id: 'incline_pushup', name: 'Incline push-up', tuning: 'untuned',
  camera: 'Side view, phone on the floor about 2 m away, you and the bench in frame.',
  // Hands on a bench ARE the exercise, and the steep body looks like a knee push-up.
  support: { ...pushupSupport, cheats: ['hand_on_thigh', 'body_shift', 'bounce'] },
};

export const declinePushup: RepExercise = {
  ...pushup, id: 'decline_pushup', name: 'Decline push-up', tuning: 'untuned',
  camera: 'Side view, phone on the floor about 2 m away, you and the chair in frame.',
};

/** Wall push-up: the body is nearly upright, so the hip-line checks are replaced by the tilt-proof one. */
export const wallPushup: RepExercise = {
  ...pushup, id: 'wall_pushup', name: 'Wall push-up', tuning: 'untuned',
  camera: 'Side view, phone at chest height about 2 m away, you and the wall in frame.',
  faults: [pushup.faults[0], straightBody],
  anyAngle: undefined, // nearly upright body: the any-angle body line (built for a body along the floor) does not fit
  // Upright body: no floor, and the shoulder-over-hand shift has no stable direction. Body line needs seen ankles.
  support: { ...pushupSupport, cheats: ['hand_on_thigh', 'bounce'], measures: undefined, position: undefined, close: false },
};

/** Pike push-up: hips stay high on purpose. Checks depth and that the pike holds (hips don't drop). */
export const pikePushup: RepExercise = {
  ...pushup, id: 'pike_pushup', name: 'Pike push-up', tuning: 'untuned',
  camera: 'Side view, phone on the floor about 2 m away, hands to feet in frame.',
  primary: { ...pushup.primary, top: 155, start: 140, bottom: 105 },
  anyAngle: undefined, // the pike check is a 2D side-view angle: side-on only
  // Hips high on purpose (not a knee push-up), and the shoulders travel forward over the hands by design.
  support: { ...pushupSupport, needed: ['shoulder', 'elbow', 'wrist', 'hip'], cheats: ['hand_on_thigh', 'bounce'], measures: undefined, position: 'pike', close: false },
  faults: [
    { ...pushup.faults[0], warn: 95, fail: 110, message: 'Not deep enough: bring your head toward the floor' },
    {
      id: 'pike_hold', measure: bodyLine, stat: 'max', bad: 'above', warn: 125, fail: 145,
      message: 'Hips dropping: keep your hips high, like an upside-down V',
      live: true, parts: ['shoulder', 'hip', 'ankle'],
    },
  ],
};
