// UNTUNED, best effort. Dips judged from a side view by the elbow angle (bench, chair, parallel bars).
// Not checked: shoulder position, how much the legs help (assisted / bench dips), the support itself.
// Web app (support checks on): counted by support/cycle.ts, one attempt per full cycle (arms locked -> shoulders
// down to about elbow level -> locked again), side view best, front view works (shoulder drop toward the hands).
// Legs and hips not needed. Thresholds: config.ts SUPPORT.DIP. Synthetic data only so far.
import { angle } from '../geometry.ts';
import { SUPPORT } from '../support/config.ts';
import { createDipModel, DIP_FRONT_TIP, DIP_SUPPORT_TIP } from '../support/cycle.ts';
import type { Measure, RepExercise } from '../types.ts';

const elbow: Measure = (p) => {
  const s = p.side('shoulder'), e = p.side('elbow'), w = p.side('wrist');
  return s && e && w ? angle(s, e, w) : null;
};

export const dip: RepExercise = {
  id: 'dip',
  name: 'Dip',
  kind: 'reps',
  tuning: 'untuned',
  camera: 'Side view, phone about 2 m away at hip height, you and the support in frame.',
  joints: ['left_shoulder', 'left_elbow', 'left_wrist', 'left_hip', 'right_shoulder', 'right_elbow', 'right_wrist', 'right_hip'],
  primary: {
    name: 'elbow', measure: elbow, top: 155, start: 140, bottom: 100, hysteresis: 8,
    lockoutMessage: 'Lock out: straighten your arms at the top',
  },
  faults: [
    {
      id: 'elbow_bottom', measure: elbow, stat: 'min', bad: 'above', warn: 95, fail: 105,
      message: 'Go lower: bend your elbows to about 90°', live: false, parts: ['shoulder', 'elbow', 'wrist'],
    },
    {
      // Safety: very deep dips load the front of the shoulder. Flagged, never rewarded.
      id: 'too_deep', measure: elbow, stat: 'min', bad: 'below', warn: 75, fail: 60,
      message: 'Too deep: stop at about 90° to protect your shoulders', live: true, parts: ['shoulder', 'elbow'],
    },
  ],
  support: {
    // Wrists are often cut off at the bottom of the picture or hidden: only the shoulders must stay in view.
    needed: ['shoulder'],
    inferable: ['hip', 'knee', 'ankle', 'heel', 'foot_index'],
    hiddenTip: 'Legs not in view: that is fine, dips are counted from your shoulders and arms',
    cheats: [],
    faults: [],
    positionTip: DIP_SUPPORT_TIP,
    frontTip: DIP_FRONT_TIP,
    minAttemptMs: SUPPORT.DIP.MIN_ATTEMPT_MS,
    cycle: createDipModel,
    upperEdge: SUPPORT.DIP.EDGE,
  },
};
