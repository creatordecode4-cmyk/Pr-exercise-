// Posture gate against phantom reps. Real videos (Dec 2026): standing up, walking in, bending down and picking up
// the phone all bent the elbows, so "not counted" climbed from 14 to 25 during 10 real push-ups. Now a rep attempt
// is only possible while the person is in a push-up position, held for about a second. Thresholds: config.ts.
import { bestChain, dist } from '../geometry.ts';
import type { PoseView } from '../types.ts';
import { sideOn } from './body.ts';
import { SUPPORT } from './config.ts';

const DEG = 180 / Math.PI;
const P = SUPPORT.POSITION;

/** Torso (shoulders to hips) angle from horizontal, degrees, from 3D world points, else 2D side-on. null = unknown. */
function torsoFromHorizontal(p: PoseView): number | null {
  const mid = (a: readonly number[] | null, b: readonly number[] | null) => (a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] : a ?? b);
  const s = mid(p.world('left_shoulder'), p.world('right_shoulder')), h = mid(p.world('left_hip'), p.world('right_hip'));
  if (s && h) return Math.atan2(Math.abs(h[1] - s[1]), Math.hypot(h[0] - s[0], h[2] - s[2])) * DEG;
  const ch = bestChain(p, ['shoulder', 'hip']);
  if (ch && sideOn(p)) {
    const [a, b] = ch.pts;
    return Math.atan2(Math.abs(b[1] - a[1]), Math.abs(b[0] - a[0])) * DEG;
  }
  return null;
}

/**
 * In a push-up position right now? true / false, or null when it can't be told (shoulder or wrist not seen).
 * - wrists at or below the shoulders (leaning on the hands);
 * - head not raised above the shoulders like when standing;
 * - prone only: torso roughly horizontal or inclined when the hips are genuinely seen (in 3D, or side-on in 2D).
 *   The pike push-up has its hips high on purpose, so it skips that one.
 */
export function inPushupPosition(p: PoseView, kind: 'prone' | 'pike'): boolean | null {
  const arm = bestChain(p, ['shoulder', 'wrist']);
  if (!arm) return null;
  const [s, w] = arm.pts;
  const len = dist(s, w);
  if (len < 0.03) return null;
  if (w[1] < s[1] - P.WRIST_ABOVE * len) return false;
  const nose = p.get('nose');
  if (nose && (s[1] - nose[1]) / len > P.HEAD_ABOVE) return false;
  if (kind === 'prone') {
    const torso = torsoFromHorizontal(p);
    if (torso !== null && torso > P.TORSO_DEG) return false;
  }
  return true;
}

/** Held in position HOLD_MS before counting; lost after LOST_MS out of it. Unknown frames (null) change nothing. */
export function createPositionGate() {
  let active = false, since: number | null = null, lostSince: number | null = null;
  return {
    get active() { return active; },
    /**
     * Not armed yet, but in position (never out of it since) for HOLD_MS by `t`: it would have armed if the posture
     * had been readable meanwhile (during a squat it reads "unknown"). The session counts a first rep ending then.
     */
    due(t: number): boolean { return !active && since !== null && t - since >= P.HOLD_MS; },
    push(v: boolean | null, t: number): boolean {
      if (v === true) {
        lostSince = null;
        if (!active) { since ??= t; if (t - since >= P.HOLD_MS) active = true; }
      } else if (v === false) {
        since = null;
        if (active) { lostSince ??= t; if (t - lostSince >= P.LOST_MS) { active = false; lostSince = null; } }
      }
      return active;
    },
  };
}
