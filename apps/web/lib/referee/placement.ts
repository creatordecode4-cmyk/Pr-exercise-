// "How to place the phone": the animated stick figures of the placement guide (components/workout/PlacementGuide).
// Pure: poses -> SVG point lists, so the drawing is unit-tested and the component only lays them out.
// Body (metres, y UP): thigh 0.45, shin 0.45, torso 0.5, upper arm 0.3, forearm 0.28 (same stick body as the
// referee's synthetic tests). One figure is drawn as a few polylines: legs, torso, arms, plus a head circle.

/** Which animated guide an exercise has. null = none yet (lunges, dips, pull-ups, rows, planks: PART 2). */
export type GuideKind = 'squat' | 'pushup';
export type GuideView = 'side' | 'front';

const PUSHUP_IDS = new Set(['pushup', 'knee_pushup', 'diamond_pushup', 'wide_pushup', 'knuckle_pushup', 'incline_pushup', 'decline_pushup']);

export function guideKind(exerciseId: string): GuideKind | null {
  if (exerciseId === 'squat') return 'squat';
  if (PUSHUP_IDS.has(exerciseId)) return 'pushup';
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

export const pose = (kind: GuideKind, view: GuideView, t: number): Pose =>
  // t: 0 = top, 1 = bottom of the movement.
  kind === 'squat' ? squatPose(178 - 108 * t, view) : pushupPose(170 - 85 * t, view);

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
export const GUIDE_TEXT: Record<GuideKind, { distance: string; side: string; front: string }> = {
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
};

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
    return lost || s.inPosition === false;
  }
  return false;
}
