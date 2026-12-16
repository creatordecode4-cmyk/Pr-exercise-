// "How to place the phone": the animated stick figures of the placement guide (components/workout/PlacementGuide).
// Pure: poses -> SVG point lists, so the drawing is unit-tested and the component only lays them out.
// Body (metres, y UP): thigh 0.45, shin 0.45, torso 0.5, upper arm 0.3, forearm 0.28 (same stick body as the
// referee's synthetic tests). One figure is drawn as a few polylines: legs, torso, arms, plus a head circle.

/** Which animated guide an exercise has. null = none yet (rows, planks). */
export type GuideKind = 'squat' | 'pushup' | 'pullup' | 'dip' | 'lunge';
/** 'back': pull-ups only, the phone BEHIND the user on the floor, tilted up (seen from below and behind). */
export type GuideView = 'side' | 'front' | 'back';

const PUSHUP_IDS = new Set(['pushup', 'knee_pushup', 'diamond_pushup', 'wide_pushup', 'knuckle_pushup', 'incline_pushup', 'decline_pushup']);

/** Dips on two bars (or two chairs) match the dip picture; bench and chair dips (hands behind you) do not. */
const BAR_DIPS = new Set(['dip', 'parallel_dips', 'assisted_dips']);

/** `exerciseId`: the referee rule's id; `catalogId`: the exercise picked (several share one rule). */
export function guideKind(exerciseId: string, catalogId: string = exerciseId): GuideKind | null {
  if (exerciseId === 'squat') return 'squat';
  if (exerciseId === 'reverse_lunge') return 'lunge'; // forward, reverse, walking lunges and split squats share it
  if (PUSHUP_IDS.has(exerciseId)) return 'pushup';
  if (exerciseId === 'pullup') return 'pullup';
  if (exerciseId === 'dip') return BAR_DIPS.has(catalogId) ? 'dip' : null;
  return null;
}

type Pt = [number, number];
/** One pose: named polylines (metres, y up) and the head centre. */
export type Pose = { lines: Pt[][]; head: Pt };

const RAD = Math.PI / 180;
const THIGH = 0.45, SHIN = 0.45, TORSO = 0.5, UPPER = 0.3, FORE = 0.28;

/** Squat at a knee angle (degrees). Side: profile facing right. Front: facing the camera, feet 0.42 m apart. */
export function squatPose(kneeDeg: number, view: GuideView): Pose {
  const bend = 180 - kneeDeg, shin = 0.3 * bend * RAD, thigh = 0.7 * bend * RAD;
  const A: Pt = [0, 0.08];
  const K: Pt = [A[0] + SHIN * Math.sin(shin), A[1] + SHIN * Math.cos(shin)];
  const H: Pt = [K[0] - THIGH * Math.sin(thigh), K[1] + THIGH * Math.cos(thigh)];
  const beta = (5 + 0.45 * 0.7 * bend) * RAD;
  const S: Pt = [H[0] + TORSO * Math.sin(beta), H[1] + TORSO * Math.cos(beta)];
  // Arms reach forward for balance as the hips go down.
  const reach = Math.min(1, bend / 100);
  if (view === 'side') {
    const E: Pt = [S[0] + UPPER * Math.sin((20 + 60 * reach) * RAD), S[1] - UPPER * Math.cos((20 + 60 * reach) * RAD)];
    const W: Pt = [E[0] + FORE * Math.sin((30 + 60 * reach) * RAD), E[1] - FORE * Math.cos((30 + 60 * reach) * RAD)];
    return { lines: [[A, K, H, S], [S, E, W], [A, [A[0] + 0.15, 0.02]]], head: [S[0] + 0.06, S[1] + 0.17] };
  }
  // Front: the knees come toward the camera, so the thigh looks shorter; the hips drop between the feet.
  const out: Pt[][] = [];
  for (const s of [1, -1]) {
    const a: Pt = [0.21 * s, A[1]], k: Pt = [0.23 * s, K[1]], h: Pt = [0.14 * s, H[1]];
    out.push([[0.24 * s, 0.02], a, k, h]);
    const sh: Pt = [0.2 * s, S[1]];
    // Arms pointing at the camera look short: elbows a little out and down, hands in front of the chest.
    const e: Pt = [0.24 * s, S[1] - 0.2 * (1 - 0.7 * reach)], w: Pt = [(0.24 - 0.12 * reach) * s, S[1] - 0.4 * (1 - 0.8 * reach)];
    out.push([sh, e, w]);
  }
  out.push([[0.14, H[1]], [-0.14, H[1]]], [[0, H[1]], [0, S[1]]], [[0.2, S[1]], [-0.2, S[1]]]);
  return { lines: out, head: [0, S[1] + 0.17] };
}

/** Push-up at an elbow angle (degrees). Side: profile, head to the right. Front: facing the phone on the floor. */
export function pushupPose(elbowDeg: number, view: GuideView): Pose {
  const d = Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(elbowDeg * RAD)); // shoulder over wrist
  if (view === 'side') {
    const W: Pt = [0, 0], S: Pt = [0, d];
    const alpha = Math.acos((FORE ** 2 + d * d - UPPER ** 2) / (2 * FORE * d));
    const dir = Math.PI / 2 + alpha; // forearm turns back toward the feet
    const E: Pt = [W[0] + FORE * Math.cos(dir), W[1] + FORE * Math.sin(dir)];
    const A: Pt = [S[0] - Math.sqrt(1.4 ** 2 - (S[1] - 0.06) ** 2), 0.06];
    return { lines: [[A, S], [S, E, W], [A, [A[0] - 0.04, 0]]], head: [S[0] + 0.14, S[1] + 0.03] };
  }
  // Front: shoulders over the hands, elbows bend out to the sides, the head comes down toward the phone.
  const out: Pt[][] = [];
  const bend = (180 - elbowDeg) / 90; // 0 at lockout, ~1 at 90°
  for (const s of [1, -1]) {
    const w: Pt = [0.3 * s, 0], sh: Pt = [0.2 * s, d];
    const e: Pt = [(0.25 + 0.15 * bend) * s, d * 0.5];
    out.push([sh, e, w]);
  }
  out.push([[0.2, d], [-0.2, d]]);
  // The body runs away from the camera: only a short, shrinking torso shows behind the shoulders.
  out.push([[0, d], [0, d + 0.12]]);
  return { lines: out, head: [0, d + 0.02] };
}

/** Shoulder-to-wrist distance for an elbow angle (law of cosines). */
const reachOf = (elbowDeg: number) => Math.sqrt(UPPER ** 2 + FORE ** 2 - 2 * UPPER * FORE * Math.cos(elbowDeg * RAD));
/** The elbow between a shoulder S and a wrist W (two circles meet); `sign` picks the side it bends to. */
function elbowBetween(S: Pt, W: Pt, sign: 1 | -1): Pt {
  const dx = W[0] - S[0], dy = W[1] - S[1], d = Math.hypot(dx, dy);
  const a = (UPPER ** 2 - FORE ** 2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, UPPER ** 2 - a * a));
  const mx = S[0] + (a * dx) / d, my = S[1] + (a * dy) / d;
  return [mx - (sign * h * dy) / d, my + (sign * h * dx) / d];
}
const BAR = 2.2, DIP_BARS = 1.1;

/**
 * Pull-up at an elbow angle (degrees): the hands stay on the bar (2.2 m), the body rises under it. Side: profile
 * facing right, elbows in front. Front: facing the phone, hands wider than the shoulders, elbows out to the sides.
 */
export function pullupPose(elbowDeg: number, view: GuideView): Pose {
  const d = reachOf(elbowDeg);
  if (view === 'side') {
    const W: Pt = [0, BAR], S: Pt = [-0.04, BAR - Math.sqrt(Math.max(0, d * d - 0.04 ** 2))];
    const E = elbowBetween(S, W, -1);
    const H: Pt = [S[0] - 0.02, S[1] - TORSO], K: Pt = [H[0] - 0.04, H[1] - THIGH], A: Pt = [K[0] - 0.12, K[1] - SHIN + 0.03];
    return { lines: [[[-0.3, BAR], [0.3, BAR]], [S, E, W], [A, K, H, S]], head: [S[0] + 0.13, S[1] + 0.22] };
  }
  const out: Pt[][] = [[[-0.5, BAR], [0.5, BAR]]];
  const v = Math.sqrt(Math.max(0, d * d - 0.16 ** 2)), sy = BAR - v;
  for (const s of [1, -1]) {
    const w: Pt = [0.36 * s, BAR], sh: Pt = [0.2 * s, sy];
    out.push([sh, elbowBetween(sh, w, s === 1 ? -1 : 1), w]);
    out.push([[0.12 * s, sy - TORSO], [0.12 * s, sy - TORSO - THIGH], [0.1 * s, sy - TORSO - THIGH - SHIN]]);
  }
  out.push([[0.2, sy], [-0.2, sy]], [[0, sy], [0, sy - TORSO]], [[0.12, sy - TORSO], [-0.12, sy - TORSO]]);
  return { lines: out, head: [0, sy + 0.24] };
}

/** The "Behind you, low" phone: on the floor (5 cm up) 1.8 m behind the bar, tilted up 30°. */
const LOW_CAM = { dist: 1.8, height: 0.05, pitch: 30 * RAD };
/** Pinhole view from LOW_CAM of a point on the body's plane (x right, y up, metres): picture x right, y up. */
function lowView([x, y]: Pt): Pt {
  const ry = y - LOW_CAM.height, s = Math.sin(LOW_CAM.pitch), c = Math.cos(LOW_CAM.pitch);
  const depth = ry * s + LOW_CAM.dist * c;
  return [x / depth, (ry * c - LOW_CAM.dist * s) / depth];
}
/** Picture units back to about the size of the other figures (picture y of the feet at the dead hang = 0). */
const LOW_SCALE = 2.8, LOW_FLOOR = 0.44;

/**
 * Pull-up seen from BEHIND and BELOW (the "Behind you, low" guide): the front figure (it is symmetric, so from behind
 * it looks the same) through a low phone tilted up. The legs are nearest the phone and look big; the hands at the bar
 * are furthest and look small, near the top of the picture (which is why the tilt matters). No face: the head is the
 * back of the head.
 */
export function pullupBackLowPose(elbowDeg: number): Pose {
  const f = pullupPose(elbowDeg, 'front');
  const map = (p: Pt): Pt => { const [x, y] = lowView(p); return [x * LOW_SCALE, (y + LOW_FLOOR) * LOW_SCALE]; };
  return { lines: f.lines.map((l) => l.map(map)), head: map(f.head) };
}

/**
 * Dip at an elbow angle (degrees): the hands stay on the bars (1.1 m), the shoulders go down to elbow level.
 * Side: profile facing right, elbows go back, knees bent with the feet behind. Front: the bars at both hands.
 */
export function dipPose(elbowDeg: number, view: GuideView): Pose {
  const lean = (170 - elbowDeg) / 80; // 0 at the top, 1 at 90°: the chest leans forward a little
  // The forearm tilts back as the elbows go behind the hands; the shoulders come down to about elbow level.
  const phi = -35 * lean * RAD;
  const W: Pt = [0, DIP_BARS], E: Pt = [FORE * Math.sin(phi), DIP_BARS + FORE * Math.cos(phi)];
  const toW = Math.atan2(W[1] - E[1], W[0] - E[0]), up = toW + elbowDeg * RAD; // turn from the forearm toward the front
  const S: Pt = [E[0] + UPPER * Math.cos(up), E[1] + UPPER * Math.sin(up)];
  if (view === 'side') {
    const H: Pt = [S[0] - 0.1 - 0.08 * lean, S[1] - TORSO], K: Pt = [H[0] + 0.05, H[1] - THIGH], A: Pt = [K[0] - 0.35, K[1] - 0.2];
    return { lines: [[[-0.45, DIP_BARS], [0.45, DIP_BARS]], [S, E, W], [A, K, H, S]], head: [S[0] + 0.06 + 0.04 * lean, S[1] + 0.2] };
  }
  // Front: the same heights; the upper arm points back, away from the phone, so it looks short.
  const out: Pt[][] = [];
  const sy = S[1];
  for (const s of [1, -1]) {
    const w: Pt = [0.25 * s, DIP_BARS], sh: Pt = [0.2 * s, sy], e: Pt = [(0.25 + 0.04 * lean) * s, E[1]];
    out.push([[0.25 * s - 0.08, DIP_BARS], [0.25 * s + 0.08, DIP_BARS]]); // the bar end, coming at the phone
    out.push([sh, e, w]);
    out.push([[0.1 * s, sy - TORSO], [0.1 * s, sy - TORSO - THIGH * 0.8], [0.05 * s, sy - TORSO - THIGH * 0.8 - 0.25]]);
  }
  out.push([[0.2, sy], [-0.2, sy]], [[0, sy], [0, sy - TORSO]], [[0.1, sy - TORSO], [-0.1, sy - TORSO]]);
  return { lines: out, head: [0, sy + 0.2] };
}

/** The knee of a two-link leg from hip H to ankle A (equal links), bent toward +x (forward). */
function kneeOf(H: Pt, A: Pt): Pt {
  const dx = A[0] - H[0], dy = A[1] - H[1], d = Math.min(THIGH + SHIN - 1e-6, Math.hypot(dx, dy));
  const off = Math.sqrt(Math.max(0, THIGH * THIGH - (d / 2) ** 2));
  let px = -dy / d, py = dx / d;
  if (px < 0) { px = -px; py = -py; }
  return [(H[0] + A[0]) / 2 + off * px, (H[1] + A[1]) / 2 + off * py];
}

/**
 * Lunge, t 0 standing -> 1 at the bottom: the front foot steps out first (by t = 0.3), then the hips go down until the
 * back knee is near the floor. Side: profile facing right. Front: facing the phone, the back leg goes away from it.
 */
export function lungePose(t: number, view: GuideView): Pose {
  const step = Math.min(1, t / 0.3), down = Math.max(0, (t - 0.3) / 0.7);
  const S = 0.8 * step;
  const hipY = Math.min(0.98 - 0.45 * down, Math.sqrt(Math.max(0, 0.898 ** 2 - (0.45 * S) ** 2)) + 0.08);
  if (view === 'side') {
    const H: Pt = [0, hipY], Af: Pt = [0.45 * S, 0.08], Ar: Pt = [-0.45 * S, 0.08 + 0.07 * step];
    const Sh: Pt = [0.02, hipY + TORSO], E: Pt = [0.06, Sh[1] - UPPER], W: Pt = [0.1, Sh[1] - UPPER - FORE];
    return {
      lines: [[[Af[0] + 0.15, 0.02], Af, kneeOf(H, Af), H], [[Ar[0] + 0.12, 0.02], Ar, kneeOf(H, Ar), H], [H, Sh], [Sh, E, W]],
      head: [Sh[0] + 0.06, Sh[1] + 0.17],
    };
  }
  // Front: the legs go toward / away from the phone, so they look short; the front knee bends out over the foot and
  // the back knee drops toward the floor between the feet.
  const kf: Pt = [0.16, hipY - 0.45 * (1 - 0.35 * down)], kr: Pt = [-0.1, Math.max(0.12, hipY - 0.45)];
  return {
    lines: [
      [[0.2, 0.0], [0.18, 0.06], kf, [0.12, hipY]],
      [[-0.1, 0.12 * step], [-0.11, 0.1 + 0.08 * step], kr, [-0.12, hipY]],
      [[0.12, hipY], [-0.12, hipY]], [[0, hipY], [0, hipY + TORSO]], [[0.2, hipY + TORSO], [-0.2, hipY + TORSO]],
      [[0.2, hipY + TORSO], [0.24, hipY + TORSO - UPPER], [0.25, hipY + TORSO - UPPER - FORE]],
      [[-0.2, hipY + TORSO], [-0.24, hipY + TORSO - UPPER], [-0.25, hipY + TORSO - UPPER - FORE]],
    ],
    head: [0, hipY + TORSO + 0.17],
  };
}

/** t: 0 = top, 1 = bottom of the movement (pull-ups: 0 = dead hang, 1 = chin over the bar). */
export const pose = (kind: GuideKind, view: GuideView, t: number): Pose =>
  kind === 'squat' ? squatPose(178 - 108 * t, view)
    : kind === 'pushup' ? pushupPose(170 - 85 * t, view)
    : kind === 'pullup' ? (view === 'back' ? pullupBackLowPose(170 - 130 * t) : pullupPose(170 - 130 * t, view))
    : kind === 'lunge' ? lungePose(t, view)
    : dipPose(170 - 80 * t, view);

/** Metres -> picture units: x right, y DOWN, origin at `at` (the floor point under the figure), `scale` units per m. */
export const toSvg = (p: Pt, at: Pt, scale: number): Pt => [at[0] + p[0] * scale, at[1] - p[1] * scale];

/** "x,y x,y …" for an SVG polyline (one decimal). */
export const pointsAttr = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/**
 * Keyframes for one figure: per polyline, the `values` of an <animate attributeName="points"> (top -> bottom -> top),
 * and the head's cx / cy values. Every keyframe of a line has the same number of points (SVG needs that to tween).
 */
export function keyframes(kind: GuideKind, view: GuideView, at: Pt, scale: number) {
  const ts = [0, 0.5, 1, 0.5, 0];
  const poses = ts.map((t) => pose(kind, view, t));
  const lines = poses[0].lines.map((_, i) => poses.map((p) => pointsAttr(p.lines[i].map((q) => toSvg(q, at, scale)))).join(';'));
  const heads = poses.map((p) => toSvg(p.head, at, scale));
  return {
    still: poses[0],
    lines,
    headX: heads.map((h) => h[0].toFixed(1)).join(';'),
    headY: heads.map((h) => h[1].toFixed(1)).join(';'),
  };
}

/** Plain words per guide, shared by the picture's label and the steps. */
export const GUIDE_TEXT: Record<GuideKind, { distance: string; side: string; front: string; back?: string }> = {
  squat: {
    distance: 'Phone on the floor or a stand, about 2 to 2.5 m away',
    side: 'Your side faces the phone. Best accuracy.',
    front: 'You face the phone. Works too: depth is estimated.',
  },
  pushup: {
    distance: 'Phone on the floor, leaning on something, about 2 m away',
    side: 'Your side faces the phone. Best accuracy.',
    front: 'Your head toward the phone. Works too.',
  },
  pullup: {
    distance: 'Phone in front or at the side, fixed (not in your hand). Phone on the floor looking up works if shoulders and elbows are visible, 1.5-2 m away is best',
    side: 'Your side faces the phone. Best accuracy.',
    front: 'You face the phone, or your back does. Works too: legs may be cut off.',
    back: 'Phone on the floor 1.5-2 m behind you, tilted up so your hands on the bar, your head and shoulders are in view. Light in front of the camera or from above, not a window behind you. Whole upper body in frame.',
  },
  lunge: {
    distance: 'Side view, whole body in frame, 2 m away (walking lunges: further back, so the whole walk fits)',
    side: 'Your side faces the phone. Best accuracy.',
    front: 'Front view works too: depth is estimated from your hips.',
  },
  dip: {
    distance: 'Phone fixed at the side of the bars, about 2 m away. Phone on the floor looking up works if shoulders and elbows are visible, 1.5-2 m away is best',
    side: 'Your side faces the phone. Best accuracy.',
    front: 'You face the phone. Works too: depth is estimated.',
  },
};

/** Which guide pictures an exercise shows: pull-ups add "Behind you, low". */
export const guideViews = (kind: GuideKind): GuideView[] => (kind === 'pullup' ? ['side', 'front', 'back'] : ['side', 'front']);

/** Shown once when the counter sees a back from a low phone (pull-ups). Plain words, no blame. */
export const BACK_LOW_TIP = 'Back view, low camera: keep your hands, head and shoulders in view, light in front of the camera, not behind you.';

/** Counting can't start or keeps failing this long: the placement guide shows itself (instead of a red error). ms. */
export const AUTO_GUIDE_MS = 4000;

export type StuckInput = {
  stage: 'idle' | 'starting' | 'setup' | 'live' | 'done' | 'error';
  /** Setup: the 3-2-1 is running (counting is about to start). */
  countdown: number | null;
  /** Setup: the one reason counting has not started (null = nothing missing). */
  reason: string | null;
  /** Setup: "hold still" is progress, not a problem. */
  holdReason: string;
  /** Live: the one message on screen and its tone. */
  message: { text: string; tone: 'bad' | 'ok' | 'calm' } | null;
  /** Live: the "part not seen" message, and the session's "out of frame" text. */
  track: string | null;
  outOfFrame: string;
  /** Live: posture gate (standing / push-up position). false = not in position, so no attempts are counted. */
  inPosition: boolean | null;
  /**
   * Pull-ups and dips: "not in the start position" is not a camera problem (you are getting on the bar, or the arms
   * are not straight yet), so only a body that is out of the picture shows the guide. Real video: the guide said
   * "Can't count yet" over someone hanging in plain view.
   */
  onBar?: boolean;
};

/**
 * Is the camera stuck in a state where it can't count? Setup: a body part the count needs is missing (not "hold
 * still", not the 3-2-1). Live: the red message is about the body not being in the picture, or the person is not in
 * the start position. The caller waits AUTO_GUIDE_MS of this before showing the guide.
 */
export function cantCount(s: StuckInput): boolean {
  if (s.stage === 'setup') return s.countdown === null && s.reason !== null && s.reason !== s.holdReason;
  if (s.stage === 'live') {
    const m = s.message;
    const lost = m !== null && m.tone === 'bad' && (m.text === s.track || m.text === s.outOfFrame);
    return lost || (s.inPosition === false && !s.onBar);
  }
  return false;
}
