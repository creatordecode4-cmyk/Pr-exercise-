// UNTUNED: thresholds are guesses until tested with real recordings.
import { angle } from '../geometry.ts';
import type { Measure, RepExercise } from '../types.ts';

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
};
