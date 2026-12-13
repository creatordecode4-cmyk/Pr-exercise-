// UNTUNED, best effort. Dips judged from a side view by the elbow angle (bench, chair, parallel bars).
// Not checked: shoulder position, how much the legs help (assisted / bench dips), the support itself.
import { angle } from '../geometry.ts';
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
};
