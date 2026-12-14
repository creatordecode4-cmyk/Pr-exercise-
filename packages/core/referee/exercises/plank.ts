import { hipLineOffset } from '../geometry.ts';
import { torsoDrop, withInferredLine } from '../support/body.ts';
import { SUPPORT } from '../support/config.ts';
import type { HoldExercise, Measure } from '../types.ts';
import { LEG_PARTS, LEGS_HIDDEN_TIP } from './pushup.ts';

/*
 * What counts as a plank "rep"
 * ----------------------------
 * A plank has no movement to count, so time is the unit:
 *   1 rep = 2 seconds held with a valid body line.
 * - Body line is valid while no fault is past its `fail` limit (hips not sagging or piking,
 *   body roughly horizontal). Warnings lower the form score but still count.
 * - Valid seconds and broken seconds are tallied separately. Every 2 s of valid hold emits one
 *   valid rep; every 2 s of broken hold emits one flagged rep with the reason.
 * - Frames where the body is not visible add no time either way.
 * Why 2 s: a 2 s quality hold is roughly the effort of one push-up rep, so a 60 s plank (30 reps)
 * earns XP in the same range as a solid push-up set. It also passes the server's
 * 0.8 s-per-rep plausibility cap. Revisit the ratio once real XP data exists.
 */

const hipOffset: Measure = (p) => {
  const s = p.side('shoulder'), h = p.side('hip'), a = p.side('ankle');
  return s && h && a ? hipLineOffset(s, h, a) : null;
};

/** How far from horizontal the shoulder-ankle line is: 0 = flat, 1 = standing. */
const tilt: Measure = (p) => {
  const s = p.side('shoulder'), a = p.side('ankle');
  if (!s || !a) return null;
  const len = Math.hypot(s[0] - a[0], s[1] - a[1], s[2] - a[2]);
  return len > 0 ? Math.abs(s[1] - a[1]) / len : null;
};

const hipLine = withInferredLine(hipOffset);
/** Tilt with the ankle hidden: the torso's angle stands in for the body's (a straight body shares one angle). */
const tiltOrTorso: Measure = (p) => {
  const v = tilt(p);
  if (v !== null) return v;
  const d = torsoDrop(p);
  return d === null ? null : Math.abs(Math.sin((d * Math.PI) / 180));
};

export const plank: HoldExercise = {
  id: 'plank',
  name: 'Plank',
  kind: 'hold',
  tuning: 'synthetic',
  camera: 'Side view, phone on the floor about 2 m away, whole body in frame.',
  joints: ['left_shoulder', 'left_hip', 'left_ankle', 'right_shoulder', 'right_hip', 'right_ankle'],
  secondsPerRep: 2,
  faults: [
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
    {
      id: 'tilt', measure: tilt, stat: 'max', bad: 'above', warn: 0.35, fail: 0.5,
      message: 'Get into plank position: body flat, side-on to the camera',
      live: true, parts: ['shoulder', 'hip', 'ankle'],
    },
  ],
  support: {
    needed: ['shoulder', 'elbow', 'hip'],
    inferable: [...LEG_PARTS],
    hiddenTip: LEGS_HIDDEN_TIP,
    cheats: ['knees_down'],
    kneeTorsoDeg: SUPPORT.PLANK.KNEE_TORSO_DEG,
    measures: () => ({
      faults: {
        hip_sag: hipLine,
        hip_pike: (p) => { const v = hipLine(p); return v === null ? null : -v; },
        tilt: tiltOrTorso,
      },
    }),
  },
};
