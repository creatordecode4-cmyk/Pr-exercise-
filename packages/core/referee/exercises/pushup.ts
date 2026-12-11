import { angle, hipLineOffset } from '../geometry.ts';
import type { Measure, RepExercise } from '../types.ts';

// Thresholds are starting values from coaching norms, tuned on synthetic data only.
// Revisit with real phone recordings (camera phase) before battles go live.

const elbow: Measure = (p) => {
  const s = p.side('shoulder'), e = p.side('elbow'), w = p.side('wrist');
  return s && e && w ? angle(s, e, w) : null;
};

const hipOffset: Measure = (p) => {
  const s = p.side('shoulder'), h = p.side('hip'), a = p.side('ankle');
  return s && h && a ? hipLineOffset(s, h, a) : null;
};

export const pushup: RepExercise = {
  id: 'pushup',
  name: 'Push-up',
  kind: 'reps',
  tuning: 'synthetic',
  camera: 'Side view, phone on the floor about 2 m away, whole body in frame.',
  joints: ['left_shoulder', 'left_elbow', 'left_wrist', 'left_hip', 'left_ankle',
    'right_shoulder', 'right_elbow', 'right_wrist', 'right_hip', 'right_ankle'],
  primary: {
    name: 'elbow',
    measure: elbow,
    top: 160,
    start: 145,
    bottom: 100,
    hysteresis: 8,
    lockoutMessage: 'Lock out: straighten your arms fully at the top',
  },
  faults: [
    {
      id: 'elbow_bottom', measure: elbow, stat: 'min', bad: 'above', warn: 90, fail: 100,
      message: 'Go lower: bend your elbows to 90°',
      live: false, parts: ['shoulder', 'elbow', 'wrist'],
    },
    {
      id: 'hip_sag', measure: hipOffset, stat: 'max', bad: 'above', warn: 0.04, fail: 0.08,
      message: 'Hips sagging: squeeze your glutes to keep one straight line',
      live: true, parts: ['shoulder', 'hip', 'knee', 'ankle'],
    },
    {
      id: 'hip_pike', measure: (p) => { const v = hipOffset(p); return v === null ? null : -v; },
      stat: 'max', bad: 'above', warn: 0.05, fail: 0.1,
      message: 'Hips too high: lower them into one straight line',
      live: true, parts: ['shoulder', 'hip', 'knee', 'ankle'],
    },
  ],
};
