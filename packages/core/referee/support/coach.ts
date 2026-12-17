// Camera coach (close / low phones). Real feedback: phones are kept close and low; the user is not told WHICH part of
// the body the camera misses or which way to move the phone. Pure, unit-tested; thresholds in config.ts SUPPORT.COACH
// (UNTESTED starting values from the research notes). Diagnostic help only: it never changes what is counted.
//
//   per joint   ok = visibility >= ADMIT (dropped under DROP), at least EDGE inside the picture, little flicker;
//               "seen" after SEEN_MS of ok, "lost" after LOST_MS of not ok
//   groups      head, shoulders, elbows, wrists, hips, knees, ankles (a group is seen when one of its joints is)
//   mode        full / upper / head_arms / silhouette / unusable
//   message     ONE at a time, ranked: nobody -> several people -> a required part cut at a named edge -> too dark ->
//               too far -> wrong tilt -> ok. Each shown at least HOLD_MS, the same one again at most once per REPEAT_MS.
//   fallbacks   after APPROX_AFTER_MS not ok: offer "continue with approximate count" / manual count; after
//               MANUAL_BIG_AFTER_MS the manual start button is shown bigger.
//   view label  Front / Side / Back changes only after VIEW_HOLD_MS; "Unsure" while the pose is poor.
import type { Frame, Joint } from '../types.ts';
import { SUPPORT } from './config.ts';

const C = () => SUPPORT.COACH;

export type Group = 'head' | 'shoulders' | 'elbows' | 'wrists' | 'hips' | 'knees' | 'ankles';
export const GROUPS: Record<Group, readonly Joint[]> = {
  head: ['nose', 'left_ear', 'right_ear', 'left_eye', 'right_eye'],
  shoulders: ['left_shoulder', 'right_shoulder'],
  elbows: ['left_elbow', 'right_elbow'],
  wrists: ['left_wrist', 'right_wrist'],
  hips: ['left_hip', 'right_hip'],
  knees: ['left_knee', 'right_knee'],
  ankles: ['left_ankle', 'right_ankle'],
};
const GROUP_WORD: Record<Group, string> = {
  head: 'Your head', shoulders: 'Your shoulders', elbows: 'Your elbows', wrists: 'Your hands', hips: 'Your hips', knees: 'Your knees', ankles: 'Your feet',
};

export type ViewMode = 'full' | 'upper' | 'head_arms' | 'silhouette' | 'unusable';
export type Edge = 'top' | 'bottom' | 'left' | 'right';

/** Parts each exercise needs in view to be counted by body position. Optional parts only improve the count. */
export const REQUIRED: Record<string, { need: readonly Group[]; nice: readonly Group[] }> = {
  // Pull-ups: shoulders (the counting signal); nose and elbows when the camera can see them.
  pullup: { need: ['shoulders'], nice: ['head', 'elbows'] },
  // Lunges: hips and knees (the spec); shoulders too, because the close counter measures the torso length.
  reverse_lunge: { need: ['shoulders', 'hips', 'knees'], nice: ['ankles'] },
};

export const COACH_TEXT = {
  nobody: 'Step into view: I can\'t see anyone',
  several: 'Only one person in view, please',
  dark: 'Too dark: turn on a light or face a window',
  tilt: (dir: 'up' | 'down') => (dir === 'up' ? 'Tilt the phone up a little' : 'Tilt the phone down a little'),
  far: 'Come a little closer to the phone',
  ok: 'Camera looks good',
  /** "Your knees are cut off at the bottom edge: move the phone back or tilt it down". */
  cut: (g: Group, e: Edge) => `${GROUP_WORD[g]} ${g === 'head' ? 'is' : 'are'} cut off at the ${e} edge: ${EDGE_FIX[e]}`,
  hidden: (g: Group) => `${GROUP_WORD[g]} ${g === 'head' ? 'is' : 'are'} not clear: move the phone back a little or add light`,
  approx: 'Continue with approximate count',
  manual: 'Count by hand instead',
} as const;
const EDGE_FIX: Record<Edge, string> = {
  top: 'move the phone back or tilt it up',
  bottom: 'move the phone back or tilt it down',
  left: 'move the phone to your left or step right',
  right: 'move the phone to your right or step left',
};

export type CoachKey = 'nobody' | 'several' | 'cut' | 'far' | 'dark' | 'tilt' | 'ok';
export type CoachMessage = { key: CoachKey; text: string; group?: Group; edge?: Edge };

/** One joint's "ok" with hysteresis in visibility and in time. */
function createJoint() {
  let seen = false, okSince: number | null = null, badSince: number | null = null, rawOk = false;
  let flips: number[] = [];
  return {
    push(vis: number, inside: boolean, t: number): boolean {
      const c = C();
      // Visibility hysteresis: admitted at ADMIT, kept down to DROP.
      const okNow = inside && (rawOk ? vis >= c.DROP : vis >= c.ADMIT);
      if (okNow !== rawOk) { flips.push(t); rawOk = okNow; }
      flips = flips.filter((x) => t - x <= 1000);
      const steady = flips.length <= c.MAX_FLIPS_PER_S;
      if (okNow && steady) { badSince = null; okSince ??= t; if (!seen && t - okSince >= c.SEEN_MS) seen = true; }
      else { okSince = null; badSince ??= t; if (seen && t - badSince >= c.LOST_MS) seen = false; }
      return seen;
    },
    get seen() { return seen; },
  };
}

/** Where a joint is relative to the picture: inside (EDGE away from every border) or the border it is past / near. */
export function edgeOf(x: number, y: number, aspect: number, margin = C().EDGE): Edge | null {
  if (y < margin) return 'top';
  if (y > 1 - margin) return 'bottom';
  if (x < margin * aspect) return 'left';
  if (x > aspect - margin * aspect) return 'right';
  return null;
}

/** Shoulder-mid to hip-mid length in picture heights, from joints seen at ADMIT; null when not measurable. */
function torsoOf(f: Frame | null): number | null {
  if (!f) return null;
  const m = (a: Joint, b: Joint) => {
    const p = [f.j[a], f.j[b]].filter((l) => l && l[3] >= C().ADMIT);
    return p.length ? [p.reduce((s, l) => s + l![0], 0) / p.length, p.reduce((s, l) => s + l![1], 0) / p.length] : null;
  };
  const sh = m('left_shoulder', 'right_shoulder'), hp = m('left_hip', 'right_hip');
  return sh && hp ? Math.hypot(sh[0] - hp[0], sh[1] - hp[1]) : null;
}

export type CoachInput = {
  frame: Frame | null;
  t: number;
  aspect: number;
  /** Exercise id (REQUIRED); unknown ids need the shoulders only. */
  exercise: string;
  /** Plausible people the detector found (numPoses 2). */
  people?: number;
  /** The lighting check says too dark / backlit. */
  dark?: boolean;
  /** Phone tilt from the motion sensor, degrees up from level (null = none). */
  pitchDeg?: number | null;
  /** The raw front / side / back label this frame (null = cannot tell). */
  view?: 'front' | 'side' | 'back' | null;
};

export type CoachOut = {
  mode: ViewMode;
  groups: Record<Group, boolean>;
  /** The one message to show now. */
  message: CoachMessage;
  /** Offer "Continue with approximate count" / manual count (not ok for APPROX_AFTER_MS). */
  offerApprox: boolean;
  /** Show the manual start button bigger, with its label (not ok for MANUAL_BIG_AFTER_MS). */
  bigManual: boolean;
  /** View label with hysteresis; 'unsure' while the pose is poor. */
  view: 'front' | 'side' | 'back' | 'unsure';
};

export function createCoach() {
  const joints = new Map<Joint, ReturnType<typeof createJoint>>();
  const lastEdge = new Map<Group, Edge>();
  let shown: { msg: CoachMessage; since: number } | null = null;
  const lastShownEnd = new Map<string, number>();
  let notOkSince: number | null = null;
  let view: CoachOut['view'] = 'unsure', viewCand: CoachOut['view'] | null = null, viewCandSince = 0;

  const id = (m: CoachMessage) => `${m.key}:${m.group ?? ''}:${m.edge ?? ''}`;

  return {
    push(inp: CoachInput): CoachOut {
      const c = C();
      const { frame, t, aspect } = inp;
      const groups = Object.fromEntries((Object.keys(GROUPS) as Group[]).map((g) => [g, false])) as Record<Group, boolean>;
      let anyRaw = false;
      for (const g of Object.keys(GROUPS) as Group[]) {
        for (const j of GROUPS[g]) {
          const l = frame?.j[j];
          let jt = joints.get(j);
          if (!jt) { jt = createJoint(); joints.set(j, jt); }
          const vis = l?.[3] ?? 0;
          const e = l ? edgeOf(l[0], l[1], aspect) : null;
          if (l && vis >= c.PRESENT) anyRaw = true;
          // Remember which border a part is cut at (the detector still places joints just past the picture).
          if (l && e) lastEdge.set(g, e);
          else if (l && vis >= c.ADMIT) lastEdge.delete(g);
          if (jt.push(vis, l !== undefined && e === null, t)) groups[g] = true;
        }
      }
      const req = REQUIRED[inp.exercise] ?? { need: ['shoulders'] as const, nice: [] };
      const core = groups.shoulders || groups.hips;
      const mode: ViewMode = !anyRaw ? 'unusable'
        : groups.shoulders && groups.hips && groups.knees && groups.ankles ? 'full'
          : groups.shoulders && groups.hips ? 'upper'
            : (groups.head || groups.shoulders) && (groups.elbows || groups.wrists) ? 'head_arms'
              : core ? 'upper' : 'silhouette';

      // The ranked message.
      const missing = req.need.find((g) => !groups[g]) ?? null;
      let want: CoachMessage;
      if (!anyRaw) want = { key: 'nobody', text: COACH_TEXT.nobody };
      else if ((inp.people ?? 1) > 1) want = { key: 'several', text: COACH_TEXT.several };
      else if (missing) {
        const e = lastEdge.get(missing);
        want = e ? { key: 'cut', text: COACH_TEXT.cut(missing, e), group: missing, edge: e } : { key: 'cut', text: COACH_TEXT.hidden(missing), group: missing };
      } else if (torsoOf(frame) !== null && torsoOf(frame)! < c.FAR_TORSO) want = { key: 'far', text: COACH_TEXT.far };
      else if (inp.dark) want = { key: 'dark', text: COACH_TEXT.dark };
      else if (inp.pitchDeg != null && Math.abs(inp.pitchDeg) > c.MAX_PITCH_DEG) want = { key: 'tilt', text: COACH_TEXT.tilt(inp.pitchDeg > 0 ? 'down' : 'up') };
      else want = { key: 'ok', text: COACH_TEXT.ok };

      // One at a time: hold HOLD_MS; the same message again at most once per REPEAT_MS after it went away.
      if (!shown) shown = { msg: want, since: t };
      else if (id(shown.msg) !== id(want) && t - shown.since >= c.HOLD_MS) {
        const again = lastShownEnd.get(id(want));
        lastShownEnd.set(id(shown.msg), t);
        if (want.key === 'ok' || again === undefined || t - again >= c.REPEAT_MS) shown = { msg: want, since: t };
        else shown = { msg: { key: 'ok', text: COACH_TEXT.ok }, since: t }; // a repeat too soon: stay quiet
      }

      const ok = want.key === 'ok' || want.key === 'dark' || want.key === 'tilt';
      if (ok) notOkSince = null; else notOkSince ??= t;
      const bad = notOkSince === null ? 0 : t - notOkSince;

      // View label with hysteresis; unsure while the pose is poor.
      const raw: CoachOut['view'] = mode === 'silhouette' || mode === 'unusable' || !inp.view ? 'unsure' : inp.view;
      if (raw === view) viewCand = null;
      else if (raw !== viewCand) { viewCand = raw; viewCandSince = t; }
      else if (t - viewCandSince >= c.VIEW_HOLD_MS) { view = raw; viewCand = null; }

      return { mode, groups, message: shown.msg, offerApprox: bad >= c.APPROX_AFTER_MS, bigManual: bad >= c.MANUAL_BIG_AFTER_MS, view };
    },
  };
}

/** Client-side count label (spec: verified / approximate / manual). Labels only: no effect on XP or the server. */
export type CountTier = 'verified' | 'approximate' | 'manual';
export function countTier(o: { rangeBased: boolean; manual?: boolean }): CountTier {
  return o.manual ? 'manual' : o.rangeBased ? 'approximate' : 'verified';
}
export const TIER_TEXT: Record<CountTier, string> = {
  verified: 'Verified count',
  approximate: 'Counted by body position (approximate)',
  manual: 'Counted by hand',
};

/** Where to put the phone (spec 9): one card per exercise, close-camera friendly. General guidance, not a rule. */
export const SPOT_CARD: Record<string, { title: string; lines: readonly string[] }> = {
  pullup: {
    title: 'Best phone spot for pull-ups',
    lines: [
      'On the floor 1 to 1.5 m in front of the bar (or behind you), leaning on a shoe or a wall.',
      'Tilted up so your shoulders and head stay in the picture at the top of each rep.',
      'Too close and the top gets cut: then the count is approximate (by body position).',
    ],
  },
  reverse_lunge: {
    title: 'Best phone spot for lunges',
    lines: [
      'Best: at your side, hip height, 2 to 2.5 m away, so your feet are in the picture.',
      'Close in front (about 1 to 1.5 m) works too: keep shoulders, hips and knees in view.',
      'Step back, not toward the phone. Without your feet in view the count is approximate.',
    ],
  },
};
