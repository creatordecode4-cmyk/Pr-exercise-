import { angle, bestChain, dist, hipLineOffset } from '../geometry.ts';
import type { Measure, RepExercise, TrackedMeasure, Vec } from '../types.ts';

// Thresholds are starting values from coaching norms, tuned on synthetic data only.
// Revisit with real phone recordings (camera phase) before battles go live.
//
// Why reps were rejected on real phones (Dec 2026 feedback, reproduced in tests/pushup-real.test.ts):
// 1. A straight arm reads about 150-158° in 2D (camera height, a soft elbow), so a 160° lockout rule failed clean reps.
// 2. With the chest near the floor the near elbow hides behind the body and drops below the confidence limit,
//    so the deepest part of the rep was never seen and the rep failed "not deep enough".
// Fix: lockout at 150°, the clearer arm each frame, and an elbow worked out from shoulder-to-wrist distance while
// the elbow itself is hidden (wrists stay planted, arm lengths are measured while the elbow is seen).

/** Elbow angle of whichever arm the camera sees more clearly this frame. */
const elbow: Measure = (p) => {
  const arm = bestChain(p, ['shoulder', 'elbow', 'wrist']);
  return arm ? angle(arm.pts[0], arm.pts[1], arm.pts[2]) : null;
};

/** Frames with a clearly seen arm needed before arm lengths are trusted for inference. */
const LENGTH_FRAMES = 3;

/**
 * Elbow angle that survives the elbow being hidden for a moment. While all three arm joints are seen it is the
 * plain angle, and it learns that arm's upper-arm and forearm lengths and where the wrist rests. When the elbow is
 * hidden, the angle comes from the shoulder-to-wrist distance (law of cosines), using the last seen wrist if the
 * wrist is hidden too. Only the shoulder must be seen.
 */
export function trackElbow(): TrackedMeasure {
  const arms = { left: { upper: 0, fore: 0, n: 0, wrist: null as Vec | null }, right: { upper: 0, fore: 0, n: 0, wrist: null as Vec | null } };
  const m = ((p) => {
    const seen = bestChain(p, ['shoulder', 'elbow', 'wrist']);
    if (seen) {
      const [s, e, w] = seen.pts;
      const a = arms[seen.side];
      const k = a.n < 10 ? 1 / (a.n + 1) : 0.1; // running mean, then a slow average
      a.upper += k * (dist(s, e) - a.upper);
      a.fore += k * (dist(e, w) - a.fore);
      a.n++;
      a.wrist = w;
      m.inferred = false;
      return angle(s, e, w);
    }
    // Elbow hidden: use the side with the best-known arm whose shoulder is seen.
    for (const side of (['left', 'right'] as const).slice().sort((x, y) => arms[y].n - arms[x].n)) {
      const a = arms[side];
      const s = p.get(`${side}_shoulder`);
      const w = p.get(`${side}_wrist`) ?? a.wrist;
      if (!s || !w || a.n < LENGTH_FRAMES) continue;
      const d = dist(s, w);
      const cos = (a.upper ** 2 + a.fore ** 2 - d ** 2) / (2 * a.upper * a.fore);
      m.inferred = true;
      return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
    }
    return null;
  }) as TrackedMeasure;
  m.inferred = false;
  return m;
}

const hipOffset: Measure = (p) => {
  const s = p.side('shoulder'), h = p.side('hip'), a = p.side('ankle');
  return s && h && a ? hipLineOffset(s, h, a) : null;
};

export const pushup: RepExercise = {
  id: 'pushup',
  name: 'Push-up',
  kind: 'reps',
  tuning: 'synthetic',
  camera: 'Phone in landscape on the floor about 2 m away, you side-on, head to feet in frame.',
  joints: ['left_shoulder', 'left_elbow', 'left_wrist', 'left_hip', 'left_ankle',
    'right_shoulder', 'right_elbow', 'right_wrist', 'right_hip', 'right_ankle'],
  primary: {
    name: 'elbow',
    measure: elbow,
    track: trackElbow,
    // Down below 100°, up above 150° (see the note at the top). 8° of hysteresis stops jitter flipping phases.
    top: 150,
    start: 140,
    bottom: 100,
    hysteresis: 8,
    lockoutMessage: 'Arms not straight at the top: push all the way up',
  },
  faults: [
    {
      id: 'elbow_bottom', measure: elbow, fromPrimary: true, stat: 'min', bad: 'above', warn: 90, fail: 100,
      message: 'Not deep enough: lower your chest until your elbows reach 90°',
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
