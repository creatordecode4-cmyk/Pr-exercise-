import { angle, bestChain, dist, FACING_LIMIT, facingRatio, hipLineOffset } from '../geometry.ts';
import { withInferredLine } from '../support/body.ts';
import type { AngleSource, AnyAngleMeasure, BodyView, Fault, Joint, Measure, PoseView, RepExercise, SidePart, SupportSpec, TrackedMeasure, Vec } from '../types.ts';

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

// ---------- Straight legs and body line (Dec 2026 phone feedback: knee push-ups were counted) ----------
// Two angles, so they read the same from any side: shoulder-hip-knee (the body line, no sagging or piking) and
// hip-knee-ankle (straight legs). On the knees the thigh rises from the floor to the hip and the shin lies back on
// the floor (or is raised), so the knee angle is about 90-145°: clearly below a straight leg's 165-180°.

/**
 * The angle at the middle part, in 3D when the frame has world points (the side seen best), else in 2D but only
 * side-on (facing the camera a 2D angle is foreshortened and means nothing). null = a part not seen: not judged.
 */
export function sideAngle(parts: readonly [SidePart, SidePart, SidePart]): Measure {
  return (p) => {
    const vis = (s: 'left' | 'right') => parts.reduce((sum, part) => sum + p.vis(`${s}_${part}` as Joint), 0);
    const order = vis('left') >= vis('right') ? (['left', 'right'] as const) : (['right', 'left'] as const);
    for (const side of order) {
      const [a, b, c] = parts.map((part) => p.world(`${side}_${part}` as Joint));
      if (a && b && c) return angle(a, b, c);
    }
    const r = facingRatio(p);
    if (r !== null && r >= FACING_LIMIT) return null;
    const seen = bestChain(p, parts);
    return seen ? angle(seen.pts[0], seen.pts[1], seen.pts[2]) : null;
  };
}

/** Shoulder-hip-knee angle: 180 = one straight line from the shoulders to the knees. */
export const bodyToKnee = sideAngle(['shoulder', 'hip', 'knee']);
/** Hip-knee-ankle angle: 180 = a straight leg. */
export const legAngle = sideAngle(['hip', 'knee', 'ankle']);

/** When the legs were never seen during a rep: the rep counts, but only as approximate (see Fault.unseen). */
export const LEGS_UNSEEN = 'Legs not in view: counted as approximate. Keep your knees and feet in the picture';
export const KNEE_PUSHUP_REASON = "Keep your legs straight: knee push-ups don't count";

/**
 * Thresholds (synthetic data; see tests/pushup-form.test.ts):
 *  body line fail 150 / warn 160: a straight body reads 170-180° with noise; 150° is a clear sag or pike (the hip
 *  about 0.13 m off a 0.95 m shoulder-knee line), the level the user asked for.
 *  legs fail 155 / warn 165: a straight leg reads 165-180° (a soft knee, 2D noise); on the knees it is 90-150°.
 */
export const LEG_FAULTS: readonly Fault[] = [
  {
    id: 'body_line_knee', measure: bodyToKnee, stat: 'min', bad: 'below', warn: 160, fail: 150,
    message: 'Body not straight: keep one line from shoulders to knees',
    live: true, parts: ['shoulder', 'hip', 'knee'], unseen: LEGS_UNSEEN,
  },
  {
    id: 'legs_straight', measure: legAngle, stat: 'min', bad: 'below', warn: 165, fail: 155,
    message: KNEE_PUSHUP_REASON,
    live: true, parts: ['hip', 'knee', 'ankle'], unseen: LEGS_UNSEEN,
    first: true, // on the knees the hip line also looks off: the knee is the real reason
  },
];

// ---------- Any camera angle (web: MediaPipe world landmarks) ----------
// Real feedback (Dec 2026): people do push-ups facing the phone. From the front, the arm's shoulder, elbow and wrist
// sit almost on one vertical line in the picture, so a 2D elbow angle means nothing. The 3D world landmarks give the
// real elbow angle from any side. The 2D angle is used when it agrees with 3D (it is less noisy side-on), or when
// there is no 3D. Facing the camera without 3D, the drop of the shoulders (per shoulder width) stands in for depth.

export const ANY_ANGLE = {
  /** 2D and 3D elbow angles within this many degrees "agree", and are averaged. */
  AGREE: 15,
  /** Shoulder width / torso length in the picture: above this the view becomes "front"… */
  FRONT_ON: 0.6,
  /** …and below this it becomes "side" again (in between it stays as it was: no flicker). */
  SIDE_ON: 0.35,
  /** Shoulder drop, in shoulder widths, that counts as full depth (70°) in the front-view fallback. UNTUNED. */
  DROP_FULL: 1.0,
  /** Frames the front-view fallback looks back for the top position (about 4 s at 30 fps). */
  TOP_FRAMES: 120,
} as const;

/** Front or side view, with hysteresis. Exported so the screen badge uses the same rule. */
export function createViewTracker() {
  let view: BodyView | null = null;
  return (p: PoseView): BodyView | null => {
    const r = facingRatio(p);
    if (r === null) return view;
    if (r >= ANY_ANGLE.FRONT_ON) view = 'front';
    else if (r <= ANY_ANGLE.SIDE_ON) view = 'side';
    else view ??= r >= FACING_LIMIT ? 'front' : 'side';
    return view;
  };
}

/** Real 3D elbow angle of one arm from world landmarks, or null. */
function worldElbow(p: PoseView, side: 'left' | 'right'): number | null {
  const s = p.world(`${side}_shoulder`), e = p.world(`${side}_elbow`), w = p.world(`${side}_wrist`);
  if (!s || !e || !w) return null;
  const a = angle(s, e, w);
  return Number.isNaN(a) ? null : a;
}

/** The arm to judge: both seen in 3D -> the clearer one (2D confidence). */
function worldArm(p: PoseView): number | null {
  const arm = bestChain(p, ['shoulder', 'elbow', 'wrist']);
  if (arm) { const a = worldElbow(p, arm.side); if (a !== null) return a; }
  return worldElbow(p, 'left') ?? worldElbow(p, 'right');
}

/**
 * Elbow angle that works from any side. Per frame:
 *  - 3D world angle when the arm is seen; averaged with the 2D angle when they agree side-on (source "blend");
 *  - no 3D, side view: the 2D angle (with the hidden-elbow bridge of trackElbow);
 *  - no 3D, front view: a stand-in angle from how far the shoulders dropped below their recent top, per shoulder
 *    width (0 drop = 180°, DROP_FULL = 70°). Rough: only for cameras that give no 3D.
 */
export function trackPushupAnyAngle(): AnyAngleMeasure {
  const flat = trackElbow();
  const viewOf = createViewTracker();
  const shoulderYs: number[] = [];
  const m = ((p) => {
    const view = viewOf(p);
    m.view = view;
    const a2 = flat(p); // always fed, so it keeps learning arm lengths
    const a3 = worldArm(p);
    let out: number | null = null, src: AngleSource | null = null;
    if (a3 !== null) {
      const agree = a2 !== null && !flat.inferred && view === 'side' && Math.abs(a2 - a3) <= ANY_ANGLE.AGREE;
      [out, src] = agree ? [(a2! + a3) / 2, 'blend'] : [a3, 'world'];
    }
    const drop = shoulderDrop(p, shoulderYs);
    if (out === null && view === 'front' && drop !== null) [out, src] = [drop, 'shoulders'];
    if (out === null && view !== 'front' && a2 !== null) [out, src] = [a2, '2d'];
    m.source = src;
    m.inferred = src === '2d' && flat.inferred;
    return out;
  }) as AnyAngleMeasure;
  m.inferred = false;
  m.view = null;
  m.source = null;
  return m;
}

/** Front-view stand-in for the elbow angle (see trackPushupAnyAngle). Keeps `ys` (recent shoulder heights). */
function shoulderDrop(p: PoseView, ys: number[]): number | null {
  const l = p.get('left_shoulder'), r = p.get('right_shoulder');
  if (!l || !r) return null;
  const width = dist(l, r);
  if (width <= 0) return null;
  const y = (l[1] + r[1]) / 2;
  ys.push(y);
  if (ys.length > ANY_ANGLE.TOP_FRAMES) ys.shift();
  const top = Math.min(...ys); // y grows downward: the highest the shoulders were lately
  const drop = (y - top) / width / ANY_ANGLE.DROP_FULL;
  return 180 - 110 * Math.max(0, Math.min(1, drop));
}

/**
 * Hip off the shoulder-ankle line from any side: in 3D when the world points are there (y is down, so sagging is
 * still positive), else in 2D but only side-on (facing the camera, a 2D body line means nothing). null = not judged.
 */
const bodyLineAnyAngle: Measure = (p) => {
  const pick = (s: 'left' | 'right') => ['shoulder', 'hip', 'ankle'].map((part) => p.world(`${s}_${part}` as Joint));
  const vis = (s: 'left' | 'right') => p.vis(`${s}_shoulder`) + p.vis(`${s}_hip`) + p.vis(`${s}_ankle`);
  const order = vis('left') >= vis('right') ? (['left', 'right'] as const) : (['right', 'left'] as const);
  for (const side of order) {
    const [s, h, a] = pick(side);
    if (s && h && a) return hipLineOffset(s, h, a);
  }
  const r = facingRatio(p);
  return r !== null && r < FACING_LIMIT ? hipOffset(p) : null;
};

/** Loose trousers: the legs are inferred from the hip, the rep is judged on the arms, shoulders and hips. */
const hipLine = withInferredLine(bodyLineAnyAngle);
export const LEG_PARTS = ['knee', 'ankle', 'heel', 'foot_index'] as const;
export const LEGS_HIDDEN_TIP = 'Legs hidden by loose clothes: fitted trousers give the most accurate check.';

export const pushupSupport: SupportSpec = {
  needed: ['shoulder', 'elbow', 'wrist'],
  inferable: [...LEG_PARTS],
  hiddenTip: LEGS_HIDDEN_TIP,
  cheats: ['knees_down', 'hands_raised', 'hand_on_thigh', 'body_shift', 'bounce'],
  position: 'prone',
  close: true,
  strictKnees: true,
  measures: () => ({
    faults: {
      hip_sag: hipLine,
      hip_pike: (p) => { const v = hipLine(p); return v === null ? null : -v; },
    },
  }),
};

export const pushup: RepExercise = {
  id: 'pushup',
  name: 'Push-up',
  kind: 'reps',
  tuning: 'synthetic',
  camera: 'Phone in landscape on the floor about 2 m away, you side-on, head to feet in frame.',
  // Feet out of the picture during a rep: with the plain side-view rules that rep is approximate (LEGS_UNSEEN), not
  // void (session.ts leaves the feet out of the anti-cheat's "in frame" joints). The setup check still asks for them.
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
    ...LEG_FAULTS,
  ],
  anyAngle: {
    track: trackPushupAnyAngle,
    faults: {
      hip_sag: bodyLineAnyAngle,
      hip_pike: (p) => { const v = bodyLineAnyAngle(p); return v === null ? null : -v; },
    },
    // The anti-cheat's "in frame" joints: the arms the rep is measured on. Facing a phone on the floor the hips and
    // feet can hide behind the body, and that must not void the rep.
    joints: ['left_shoulder', 'left_elbow', 'left_wrist', 'right_shoulder', 'right_elbow', 'right_wrist'],
  },
  support: pushupSupport,
};
