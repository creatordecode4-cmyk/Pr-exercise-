import { angle, both, dist } from '../geometry.ts';
import type { Measure, RepExercise } from '../types.ts';

// Thresholds are starting values, tuned on synthetic data only.
// Revisit with real phone recordings (camera phase) before battles go live.

const knee: Measure = (p) =>
  both((s) => {
    const h = p.get(`${s}_hip`), k = p.get(`${s}_knee`), a = p.get(`${s}_ankle`);
    return h && k && a ? angle(h, k, a) : null;
  });

/** Hip height relative to knee, as a share of thigh length. Positive = hip below knee. */
const hipBelowKnee: Measure = (p) =>
  both((s) => {
    const h = p.get(`${s}_hip`), k = p.get(`${s}_knee`);
    return h && k ? (h[1] - k[1]) / dist(h, k) : null;
  });

/** Knee gap / ankle gap (left-right). Below 1 = knees closer than feet = caving in. Needs a front view. */
const kneeGap: Measure = (p) => {
  const lk = p.get('left_knee'), rk = p.get('right_knee'), la = p.get('left_ankle'), ra = p.get('right_ankle');
  if (!lk || !rk || !la || !ra) return null;
  const feet = Math.abs(la[0] - ra[0]);
  return feet > 0 ? Math.abs(lk[0] - rk[0]) / feet : null;
};

/** Heel height above toes, as a share of shin length. Positive = heel up. Worst side counts. */
const heelLift: Measure = (p) => {
  const side = (s: 'left' | 'right') => {
    const h = p.get(`${s}_heel`), t = p.get(`${s}_foot_index`), k = p.get(`${s}_knee`), a = p.get(`${s}_ankle`);
    return h && t && k && a ? (t[1] - h[1]) / dist(k, a) : null;
  };
  const l = side('left'), r = side('right');
  return l === null ? r : r === null ? l : Math.max(l, r);
};

export const squat: RepExercise = {
  id: 'squat',
  kind: 'reps',
  camera: 'Front view, phone at hip height about 2.5 m away, whole body and feet in frame.',
  joints: ['left_hip', 'left_knee', 'left_ankle', 'left_heel', 'left_foot_index',
    'right_hip', 'right_knee', 'right_ankle', 'right_heel', 'right_foot_index'],
  primary: {
    name: 'knee',
    measure: knee,
    top: 160,
    start: 145,
    bottom: 110,
    hysteresis: 8,
    lockoutMessage: 'Stand all the way up between reps',
  },
  faults: [
    {
      id: 'hip_below_knee', measure: hipBelowKnee, stat: 'max', bad: 'below', warn: 0.1, fail: 0,
      message: 'Squat deeper: hips below your knees',
    },
    {
      id: 'knee_gap', measure: kneeGap, stat: 'min', bad: 'below', warn: 0.9, fail: 0.75,
      message: 'Knees caving in: push them out over your toes',
    },
    {
      id: 'heel_lift', measure: heelLift, stat: 'max', bad: 'above', warn: 0.03, fail: 0.08,
      message: 'Heels lifting: keep your whole foot on the floor',
    },
  ],
};
