import { angle, dist } from '../geometry.ts';
import { SUPPORT } from '../support/config.ts';
import { createSquatModel } from '../support/squat.ts';
import type { Fault, Joint, Measure, RepExercise } from '../types.ts';
import { LEG_PARTS, LEGS_HIDDEN_TIP } from './pushup.ts';

// Phone app (no support checks): SIDE VIEW ONLY, 2D, the original rules below.
// Web app (support + any angle): side OR front view, counted by support/squat.ts (3D world angle, 2D side angle,
// thigh height from the front, hip drop with hidden knees, against a standing baseline), with a standing posture
// gate and the support faults below (partial depth = a tip). Knees caving in is checked from the front.
// Thresholds tuned on synthetic data only; revisit with real phone recordings.

/** Front view: shown as a calm tip while the camera sees the person from the front. */
export const FRONT_DEPTH_TIP = 'Depth is estimated from the front. For the most exact depth put the phone at your side.';
/** Not counted: the knees never bent to SQUAT_COUNT.MIN_KNEE_DEG. */
export const SQUAT_TOO_SHALLOW = 'Not deep enough: bend your knees until your thighs are at least halfway down';
/** Counted, with this tip: deeper than the minimum but the hips stayed above the knees. */
export const SQUAT_PARTIAL_TIP = 'Partial squat (counted): for full depth, lower your hips to knee level or below';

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

const HEEL_LIFT: Fault = {
  id: 'heel_lift', measure: heelLift, stat: 'max', bad: 'above', warn: 0.03, fail: 0.08,
  message: 'Heels lifting: keep your whole foot on the floor', live: true, parts: ['ankle', 'heel', 'foot_index'],
};

const TORSO_JOINTS: readonly Joint[] = ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'];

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
    HEEL_LIFT,
  ],
  // Any angle (web): the same squat model; the anti-cheat watches the torso, which every view sees.
  anyAngle: {
    track: () => createSquatModel().kneeAngle as ReturnType<NonNullable<RepExercise['anyAngle']>['track']>,
    faults: {},
    joints: TORSO_JOINTS,
  },
  // Web app: hidden or loose-trouser legs are worked out (support/squat.ts); heel lift only side-on with the feet
  // clearly seen. Partial squats count with a tip; shallower than SQUAT_COUNT.MIN_KNEE_DEG is not counted.
  support: {
    needed: ['shoulder', 'hip'],
    inferable: [...LEG_PARTS],
    hiddenTip: LEGS_HIDDEN_TIP,
    standing: true,
    position: 'standing',
    minAttemptMs: SUPPORT.SQUAT_COUNT.MIN_ATTEMPT_MS,
    frontTip: FRONT_DEPTH_TIP,
    cheats: ['hand_anchor', 'hands_on_knees', 'bounce', 'knee_cave', 'lean'],
    get faults() { return supportFaults(); },
    measures: () => {
      const m = createSquatModel();
      return { primary: m.kneeAngle, faults: { hip_below_knee: m.depth, heel_lift: m.heelLift } };
    },
  },
};

/** The support faults (web app): depth gate on the knee angle, full depth as a tip, heel lift unchanged. */
function supportFaults(): Fault[] {
  const min = SUPPORT.SQUAT_COUNT.MIN_KNEE_DEG;
  return [
    {
      id: 'squat_depth', measure: knee, fromPrimary: true, stat: 'min', bad: 'above', warn: min - 0.5, fail: min,
      message: SQUAT_TOO_SHALLOW, live: false, parts: ['hip', 'knee'],
    },
    {
      // A tip only: the fail limit (-2) is below standing (-1), so it can never fail. Penalty grows with how far
      // above the knees the hips stayed.
      id: 'hip_below_knee', measure: hipBelowKnee, stat: 'max', bad: 'below', warn: 0, fail: -2,
      message: SQUAT_PARTIAL_TIP, live: false, parts: ['hip', 'knee'],
    },
    HEEL_LIFT,
  ];
}
