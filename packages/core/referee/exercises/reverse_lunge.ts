// Phone app (no support checks): side view, 2D, the original rules below (UNTUNED).
// Web app (support + any angle): counted by support/lunge.ts (#33): how far the hips came down towards the feet
// along the body axis (3D world points, else 2D), any view, walking lunges too; stride, front / rear knee and the leg
// in front for the decision log. Thresholds: config.ts SUPPORT.LUNGE, tuned on synthetic data only.
import { angle } from '../geometry.ts';
import { SUPPORT } from '../support/config.ts';
import { createLungeModel } from '../support/lunge.ts';
import type { Fault, Measure, RepExercise } from '../types.ts';
import { LEG_PARTS, LEGS_HIDDEN_TIP } from './pushup.ts';

/** Not counted: the hips did not come down far enough. */
export const LUNGE_TOO_SHALLOW = 'Not deep enough: lower your back knee toward the floor';
/** Counted with this tip: deep enough to count, not a full lunge. */
export const LUNGE_PARTIAL_TIP = 'Partial lunge (counted): for full depth, bring your back knee close to the floor';
/** Not counted: the feet stayed close together (a squat or a dip, not a lunge). */
export const LUNGE_STRIDE = 'Stride too short: step further (that looked like a squat)';
/** Not counted: the front knee hardly bent. */
export const LUNGE_FRONT_KNEE = 'Bend your front knee more: aim for about 90°';
/** Tip: the rear knee stayed high. */
export const LUNGE_REAR_KNEE = 'Bend your back knee more: lower it toward the floor';
/** Tip: no foot seen, the depth came from the hips alone. */
export const LUNGE_FEET_HIDDEN = 'Feet not in view: depth is estimated. Keep your whole body, feet too, in the picture';
/** Front view: shown as a calm tip. */
export const LUNGE_FRONT_TIP = 'Front view works too. For the most exact depth put the phone at your side.';

/** The more bent knee of the two (legs alternate, and the far one may be hidden). */
const knee: Measure = (p) => {
  const side = (s: 'left' | 'right') => {
    const h = p.get(`${s}_hip`), k = p.get(`${s}_knee`), a = p.get(`${s}_ankle`);
    return h && k && a ? angle(h, k, a) : null;
  };
  const l = side('left'), r = side('right');
  return l === null ? r : r === null ? l : Math.min(l, r);
};

/** Torso lean from vertical, in degrees. */
const lean: Measure = (p) => {
  const s = p.side('shoulder'), h = p.side('hip');
  return s && h ? (Math.atan2(Math.abs(s[0] - h[0]), Math.abs(h[1] - s[1])) * 180) / Math.PI : null;
};

export const reverseLunge: RepExercise = {
  id: 'reverse_lunge',
  name: 'Reverse lunge',
  kind: 'reps',
  tuning: 'untuned',
  camera: 'Side view, phone at hip height about 2.5 m away, step back along the line the camera sees.',
  joints: ['left_shoulder', 'left_hip', 'left_knee', 'left_ankle',
    'right_shoulder', 'right_hip', 'right_knee', 'right_ankle'],
  primary: {
    name: 'knee', measure: knee, top: 160, start: 145, bottom: 110, hysteresis: 8,
    lockoutMessage: 'Not locked out: stand all the way up between reps',
  },
  faults: [
    {
      id: 'knee_bottom', measure: knee, stat: 'min', bad: 'above', warn: 95, fail: 110,
      message: 'Go lower: bring your back knee toward the floor', live: false, parts: ['hip', 'knee', 'ankle'],
    },
    {
      id: 'torso_lean', measure: lean, stat: 'max', bad: 'above', warn: 20, fail: 35,
      message: 'Chest up: keep your torso upright', live: true, parts: ['shoulder', 'hip'],
    },
  ],
  // Web app: the lunge model (any view, walking lunges), the reasons below in the decision log.
  support: {
    needed: ['shoulder', 'hip'],
    inferable: [...LEG_PARTS],
    hiddenTip: LEGS_HIDDEN_TIP,
    standing: true,
    position: 'standing',
    travels: true,
    anyView: true,
    minAttemptMs: SUPPORT.LUNGE.MIN_ATTEMPT_MS,
    torsoDrop: true,
    frontTip: LUNGE_FRONT_TIP,
    // No 'hands_on_knees': arms hanging by the sides pass the front knee at the bottom of every lunge (a false tip).
    cheats: ['hand_anchor', 'lean'],
    get faults() { return supportFaults(); },
    measures: () => {
      const m = createLungeModel();
      return { primary: m.angle, faults: { lunge_stride: m.stride, front_knee: m.frontKnee, rear_knee: m.rearKnee, feet_hidden: m.feetHidden } };
    },
  },
};

/** Measures for the support faults; the real ones come from the lunge model (measures()). */
const none: Measure = () => null;

/** The support faults (web app). Order = which reason is shown first when several fail. */
function supportFaults(): Fault[] {
  const C = SUPPORT.LUNGE;
  return [
    {
      id: 'lunge_depth', measure: knee, fromPrimary: true, stat: 'min', bad: 'above', warn: C.DEPTH_FAIL - 0.5, fail: C.DEPTH_FAIL,
      message: LUNGE_TOO_SHALLOW, live: false, parts: ['hip', 'knee', 'ankle'],
    },
    {
      // A tip only: counted, not a full lunge.
      id: 'lunge_partial', measure: knee, fromPrimary: true, stat: 'min', bad: 'above', warn: C.DEPTH_WARN, fail: 999,
      message: LUNGE_PARTIAL_TIP, live: false, parts: ['hip', 'knee', 'ankle'],
    },
    {
      id: 'lunge_stride', measure: none, stat: 'max', bad: 'below', warn: C.MIN_STRIDE + 0.1, fail: C.MIN_STRIDE,
      message: LUNGE_STRIDE, live: false, parts: ['ankle'],
    },
    {
      id: 'front_knee', measure: none, stat: 'min', bad: 'above', warn: C.FRONT_KNEE_WARN, fail: C.FRONT_KNEE_FAIL,
      message: LUNGE_FRONT_KNEE, live: false, parts: ['hip', 'knee', 'ankle'],
    },
    {
      // A tip only (fail 999 can never be reached).
      id: 'rear_knee', measure: none, stat: 'min', bad: 'above', warn: C.REAR_KNEE_WARN, fail: 999,
      message: LUNGE_REAR_KNEE, live: false, parts: ['hip', 'knee', 'ankle'],
    },
    {
      // A tip only: 1 = depth from the hips alone for the whole rep.
      id: 'feet_hidden', measure: none, stat: 'min', bad: 'above', warn: 0.5, fail: 2,
      message: LUNGE_FEET_HIDDEN, live: false, parts: ['ankle'],
    },
    {
      id: 'torso_lean', measure: lean, stat: 'max', bad: 'above', warn: 20, fail: 35,
      message: 'Chest up: keep your torso upright', live: true, parts: ['shoulder', 'hip'],
    },
  ];
}
