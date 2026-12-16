// Anti-cheat signals. They flag; they don't accuse. A flagged rep doesn't count, and the set's flags
// are stored with the session for review. Thresholds are first guesses: revisit with real recordings.
import { readKeys } from './frame.ts';
import type { Exercise, Frame, Joint } from './types.ts';

export const INTEGRITY = {
  /** A problem must last this long to count (a single bad frame is just detector noise). */
  MIN_EPISODE_MS: 500,
  /** Mean key-joint confidence below this = the detector is guessing. */
  LOW_CONFIDENCE: 0.3,
  /** Hip moving more than this between two frames (image heights) is not a human movement at 20+ fps. */
  JUMP: 0.15,
  /** Frames further apart than this aren't compared for jumps (dropped frames make big moves normal). */
  JUMP_MAX_GAP_MS: 150,
  /** Rep durations need at least this many reps before timing is judged. */
  TIMING_MIN_REPS: 5,
  /** Spread (std / mean) of rep durations below this looks machine-made. People vary by 5-15%. */
  TIMING_MIN_SPREAD: 0.02,
} as const;

export type IntegrityFlags = {
  /** Times the body left the frame for MIN_EPISODE_MS or more. */
  out_of_frame: number;
  /** Times landmark confidence stayed very low. */
  low_confidence: number;
  /** Sudden pose jumps (cuts in a video, a photo swapped in, tracking jumping to someone else). */
  pose_jump: number;
  /** Every rep took almost exactly the same time. */
  identical_timing: boolean;
};

export type IntegrityEvent = keyof Omit<IntegrityFlags, 'identical_timing'>;

export const INTEGRITY_REASONS: Record<IntegrityEvent | 'identical_timing', string> = {
  out_of_frame: 'Body out of frame: keep your whole body, head to feet, in view',
  low_confidence: 'Camera lost you: add light and keep your body clear',
  pose_jump: 'Tracking jumped: keep the phone still and nobody else in frame',
  identical_timing: 'Every rep took exactly the same time: set marked for review',
};

/** Spread (std / mean) of a list of durations. */
export function timingSpread(ms: readonly number[]): number {
  const mean = ms.reduce((s, v) => s + v, 0) / ms.length;
  const sd = Math.sqrt(ms.reduce((s, v) => s + (v - mean) ** 2, 0) / ms.length);
  return mean > 0 ? sd / mean : 0;
}

export const identicalTiming = (repMs: readonly number[]) =>
  repMs.length >= INTEGRITY.TIMING_MIN_REPS && timingSpread(repMs) < INTEGRITY.TIMING_MIN_SPREAD;

/**
 * `opts` (upper-body view only; defaults = the normal rules): a problem must last `episodeMs`, and a jump must hold
 * for `jumpFrames` frames (one blurred frame that snaps back is not "tracking jumped").
 */
export function createIntegrity(ex: Exercise, aspect: number, opts: { episodeMs?: number; jumpFrames?: number; nose?: boolean } = {}) {
  const episodeMs = opts.episodeMs ?? INTEGRITY.MIN_EPISODE_MS;
  const jumpFrames = Math.max(1, opts.jumpFrames ?? 1);
  let pending: { from: [number, number]; n: number } | null = null; // a jump waiting to be confirmed
  const flags: IntegrityFlags = { out_of_frame: 0, low_confidence: 0, pose_jump: 0, identical_timing: false };
  // When each kind of problem started (null = not happening), and whether it was already counted.
  const since: Record<'out_of_frame' | 'low_confidence', number | null> = { out_of_frame: null, low_confidence: null };
  const counted = { out_of_frame: false, low_confidence: false };
  let prev: { t: number; hip: [number, number]; key: Joint } | null = null;

  const episode = (kind: 'out_of_frame' | 'low_confidence', on: boolean, t: number): IntegrityEvent | null => {
    if (!on) {
      since[kind] = null;
      counted[kind] = false;
      return null;
    }
    since[kind] ??= t;
    if (!counted[kind] && t - since[kind]! >= episodeMs) {
      counted[kind] = true;
      flags[kind]++;
      return kind;
    }
    return null;
  };

  return {
    get flags(): IntegrityFlags { return { ...flags }; },
    /** What is wrong with the camera view right now (even before it counts as an episode), or null. */
    get troubled(): 'out_of_frame' | 'low_confidence' | null {
      return since.out_of_frame !== null ? 'out_of_frame' : since.low_confidence !== null ? 'low_confidence' : null;
    },

    /** Feed every frame. Returns a problem the moment it is counted, else null. */
    push(frame: Frame): IntegrityEvent | null {
      const r = readKeys(ex, frame, aspect, opts.nose ?? true);
      const out = episode('out_of_frame', r.outside.length > 0, frame.t);
      const low = episode('low_confidence', r.outside.length === 0 && r.mean < INTEGRITY.LOW_CONFIDENCE, frame.t);

      let jump: IntegrityEvent | null = null;
      // The hip anchors the jump check; any-angle push-ups watch only the arms, so the shoulder stands in there.
      const hipKey = r.keys.find((k): k is Joint => k.endsWith('_hip')) ?? r.keys.find((k): k is Joint => k.endsWith('_shoulder'));
      const hip = hipKey ? frame.j[hipKey] : undefined;
      // The anchor side can switch between frames (whichever side is more visible): comparing the left shoulder
      // with the right one is a "jump" of a whole shoulder width. Only the same joint is compared.
      if (prev && hipKey !== prev.key) { prev = null; pending = null; }
      if (hip && hipKey && r.outside.length === 0) {
        if (pending) {
          // Still far from where it was before the jump: one more frame of evidence. Back near: it was a glitch.
          if (Math.hypot(hip[0] - pending.from[0], hip[1] - pending.from[1]) > INTEGRITY.JUMP) {
            if (++pending.n >= jumpFrames) { flags.pose_jump++; jump = 'pose_jump'; pending = null; }
          } else pending = null;
        } else if (prev && frame.t - prev.t <= INTEGRITY.JUMP_MAX_GAP_MS &&
          Math.hypot(hip[0] - prev.hip[0], hip[1] - prev.hip[1]) > INTEGRITY.JUMP) {
          if (jumpFrames === 1) { flags.pose_jump++; jump = 'pose_jump'; } else pending = { from: prev.hip, n: 1 };
        }
        prev = { t: frame.t, hip: [hip[0], hip[1]], key: hipKey };
      } else { prev = null; pending = null; }

      return out ?? low ?? jump;
    },

    /** Call once at the end with each rep's duration (ms). */
    finishTiming(repMs: readonly number[]) {
      flags.identical_timing = identicalTiming(repMs);
      return flags.identical_timing;
    },
  };
}
