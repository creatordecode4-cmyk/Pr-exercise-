import { angle, dist } from '../geometry.ts';
import { createLegModel } from '../support/body.ts';
import type { Measure, RepExercise } from '../types.ts';
import { LEG_PARTS, LEGS_HIDDEN_TIP } from './pushup.ts';

// SIDE VIEW ONLY, 2D. Depth (z) is not used: detectors guess it badly.
// Not checked: knees caving in. That needs a front view, which breaks the depth and heel checks,
// so the squat gives it up. Revisit if we ever add a second camera angle.
// Thresholds tuned on synthetic data only; revisit with real phone recordings.

const knee: Measure = (p) => {
  const h = p.side('hip'), k = p.side('knee'), a = p.side('ankle');
  return h && k && a ? angle(h, k, a) : null;
};

/** Hip height relative to knee, as a share of thigh length. Positive = hip below knee. */
const hipBelowKnee: Measure = (p) => {
  const h = p.side('hip'), k = p.side('knee');
  return h && k ? (h[1] - k[1]) / dist(h, k) : null;
};

/** Heel height above toes, as a share of shin length. Positive = heel up. */
const heelLift: Measure = (p) => {
  const h = p.side('heel'), t = p.side('foot_index'), k = p.side('knee'), a = p.side('ankle');
  return h && t && k && a ? (t[1] - h[1]) / dist(k, a) : null;
};

export const squat: RepExercise = {
  id: 'squat',
  name: 'Squat',
  kind: 'reps',
  tuning: 'synthetic',
  camera: 'Side view, phone at hip height about 2.5 m away, whole body and feet in frame.',
  joints: ['left_shoulder', 'left_hip', 'left_knee', 'left_ankle', 'left_heel', 'left_foot_index',
    'right_shoulder', 'right_hip', 'right_knee', 'right_ankle', 'right_heel', 'right_foot_index'],
  primary: {
    name: 'knee',
    measure: knee,
    top: 160,
    start: 145,
    bottom: 110,
    hysteresis: 8,
    lockoutMessage: 'Not locked out: stand all the way up between reps',
  },
  faults: [
    {
      id: 'hip_below_knee', measure: hipBelowKnee, stat: 'max', bad: 'below', warn: 0.1, fail: 0,
      message: 'Squat deeper: hips below your knees', live: false, parts: ['hip', 'knee'],
    },
    {
      id: 'heel_lift', measure: heelLift, stat: 'max', bad: 'above', warn: 0.03, fail: 0.08,
      message: 'Heels lifting: keep your whole foot on the floor', live: true, parts: ['ankle', 'heel', 'foot_index'],
    },
  ],
  // Loose trousers: the knee angle and depth come from how far the hip drops (see createLegModel). Heel lift is
  // only judged when the feet are clearly seen.
  support: {
    needed: ['shoulder', 'hip'],
    inferable: [...LEG_PARTS],
    hiddenTip: LEGS_HIDDEN_TIP,
    standing: true,
    cheats: ['hand_anchor', 'hands_on_knees', 'bounce', 'knee_cave', 'lean'],
    measures: () => {
      const legs = createLegModel();
      return { primary: legs.kneeAngle, faults: { hip_below_knee: legs.depth } };
    },
  },
};
