// UNTUNED: thresholds are guesses until tested with real recordings.
import { angle, dist } from '../geometry.ts';
import type { Measure, RepExercise } from '../types.ts';

const elbow: Measure = (p) => {
  const s = p.side('shoulder'), e = p.side('elbow'), w = p.side('wrist');
  return s && e && w ? angle(s, e, w) : null;
};

/** Nose height relative to the hands (the bar), as a share of forearm length. Negative = nose above bar. */
const noseVsBar: Measure = (p) => {
  const n = p.get('nose'), w = p.side('wrist'), e = p.side('elbow');
  return n && w && e ? (n[1] - w[1]) / dist(e, w) : null;
};

/** Sideways hip swing relative to the shoulders, as a share of torso length. */
const swing: Measure = (p) => {
  const s = p.side('shoulder'), h = p.side('hip');
  return s && h ? Math.abs(h[0] - s[0]) / dist(s, h) : null;
};

export const pullup: RepExercise = {
  id: 'pullup',
  name: 'Pull-up',
  kind: 'reps',
  tuning: 'untuned',
  camera: 'Side view, phone about 2.5 m away, the bar and your whole body in frame.',
  joints: ['nose', 'left_shoulder', 'left_elbow', 'left_wrist', 'left_hip',
    'right_shoulder', 'right_elbow', 'right_wrist', 'right_hip'],
  // "top" here is the dead hang (arms straight), "bottom" is the pulled-up position.
  primary: {
    name: 'elbow', measure: elbow, top: 155, start: 140, bottom: 90, hysteresis: 8,
    lockoutMessage: 'Not locked out: hang with straight arms between reps',
  },
  faults: [
    {
      id: 'chin_over_bar', measure: noseVsBar, stat: 'min', bad: 'above', warn: -0.15, fail: 0,
      message: 'Pull higher: get your chin over the bar', live: false, parts: ['shoulder', 'elbow', 'wrist'],
    },
    {
      id: 'swing', measure: swing, stat: 'max', bad: 'above', warn: 0.25, fail: 0.45,
      message: 'Swinging: keep your legs still and pull with your arms', live: true, parts: ['shoulder', 'hip'],
    },
  ],
};
