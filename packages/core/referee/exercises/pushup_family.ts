// Push-up variants for the camera referee. All are judged from a SIDE view, in 2D.
// Thresholds start from the standard push-up (tuned on SYNTHETIC data only) and are marked 'untuned'
// until checked on real recordings.
//
// What a side camera can NOT see, for any push-up: hand width or shape (wide, diamond, knuckle, archer),
// and elbows flaring out. Those are in the plane facing the camera. The UI says so instead of pretending.
import { angle, FACING_LIMIT, facingRatio, hipLineOffset } from '../geometry.ts';
import type { Fault, Joint, Measure, RepExercise } from '../types.ts';
import { LEG_FAULTS, pushup, pushupSupport } from './pushup.ts';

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
  // Straight legs and the shoulder-knee line too: both are angles, so they work at the wall's upright tilt.
  faults: [pushup.faults[0], straightBody, ...LEG_FAULTS],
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
    // Straight legs only: the shoulder-hip-knee line is bent on purpose in a pike.
    LEG_FAULTS[1],
  ],
};

// ---------- Knee push-up (PRACTICE ONLY: not in the database, no XP) ----------
// Dec 2026 feedback: knee push-ups were counted as full ones. A full push-up now voids a rep when a knee is
// genuinely seen on the floor; this is the exercise to choose instead. Same counting (elbow angle, any angle, the
// close / upper-body view), no knee check, and the body line runs shoulder-hip-KNEE (the knees are the pivot).

/** Hip off the shoulder-knee line: 3D world points from any side, else 2D side-on only. null = knee not seen. */
const kneeLine: Measure = (p) => {
  const vis = (s: 'left' | 'right') => p.vis(`${s}_shoulder`) + p.vis(`${s}_hip`) + p.vis(`${s}_knee`);
  const order = vis('left') >= vis('right') ? (['left', 'right'] as const) : (['right', 'left'] as const);
  for (const side of order) {
    const [s, h, k] = (['shoulder', 'hip', 'knee'] as const).map((part) => p.world(`${side}_${part}` as Joint));
    if (s && h && k) return hipLineOffset(s, h, k);
  }
  const r = facingRatio(p);
  if (r !== null && r >= FACING_LIMIT) return null;
  const s = p.side('shoulder'), h = p.side('hip'), k = p.side('knee');
  return s && h && k ? hipLineOffset(s, h, k) : null;
};
const kneeLinePike: Measure = (p) => { const v = kneeLine(p); return v === null ? null : -v; };

const KNEE_PARTS = ['shoulder', 'hip', 'knee'] as const;
export const kneePushup: RepExercise = {
  ...pushup, id: 'knee_pushup', name: 'Knee push-up', tuning: 'untuned',
  camera: 'Phone on the floor about 2 m away, side-on or facing it, head to knees in frame.',
  joints: ['left_shoulder', 'left_elbow', 'left_wrist', 'left_hip', 'left_knee',
    'right_shoulder', 'right_elbow', 'right_wrist', 'right_hip', 'right_knee'],
  faults: [
    pushup.faults[0],
    { ...pushup.faults[1], measure: kneeLine, message: 'Hips sagging: keep one straight line from shoulders to knees', parts: [...KNEE_PARTS] },
    { ...pushup.faults[2], measure: kneeLinePike, message: 'Hips too high: lower them into one line from shoulders to knees', parts: [...KNEE_PARTS] },
  ],
  anyAngle: { ...pushup.anyAngle!, faults: { hip_sag: kneeLine, hip_pike: kneeLinePike } },
  // No knee check (knees on the floor ARE the exercise); the legs below the knee don't matter.
  support: {
    ...pushupSupport,
    cheats: ['hands_raised', 'hand_on_thigh', 'body_shift', 'bounce'],
    strictKnees: false,
    hiddenTip: 'Knees hidden: keep your knees in the picture to check the line from shoulders to knees.',
    measures: () => ({ faults: { hip_sag: kneeLine, hip_pike: kneeLinePike } }),
  },
};
