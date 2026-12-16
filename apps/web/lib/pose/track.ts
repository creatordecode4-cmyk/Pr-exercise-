// Cleans the model's 33 landmarks over time, before the referee sees them:
//  1. a whole-pose jump (a different person, a poster, the sofa) is held back, not believed at once;
//  2. a single joint that teleports for a frame is held back too;
//  3. joints are smoothed (one-euro: steady when still, little lag when moving);
//  4. a joint lost for a moment (≤ HOLD_MS) keeps its last place, its confidence fading;
//  5. side-on, the far side's joints hidden behind the near side are filled in from the near side,
//     with a confidence (INFERRED_VIS) that the referee accepts but the stick figure does not draw.
// Pure (no MediaPipe, no DOM), so it is unit-tested. Points are in the original picture (see rotate.ts).
import type { Mark } from './rotate';
import { KEY_JOINTS } from './rotate.ts';

export const TRACK = {
  /** A joint seen at or above this is "seen". Same as the referee's own minimum. */
  SEEN: 0.5,
  /** A joint lost for up to this long keeps its last place. ms. */
  HOLD_MS: 300,
  /** Whole-pose jump: the body centre moving more than this many torso lengths in one frame… */
  JUMP_MOVE: 0.6,
  /** …or the torso changing size by more than this factor… */
  JUMP_SCALE: 1.6,
  /** …is held back this long; if the new pose is still there after that, it is real and accepted. ms. */
  JUMP_HOLD_MS: 400,
  /** One joint moving more than this many torso lengths in one frame while the body is still: a glitch. */
  JOINT_JUMP: 0.7,
  /** A glitching joint is held back for at most this long. ms. */
  JOINT_HOLD_MS: 150,
  /** Confidence given to a filled-in far-side joint: above the referee's 0.5, below the stick figure's 0.65. */
  INFERRED_VIS: 0.6,
  /** Fill in the far side only when its (unsure) shoulder sits within this many torso lengths of the near one: side-on. */
  SIDE_ON: 0.35,
  /** One-euro filter settings (units: picture heights, seconds). */
  MIN_CUTOFF: 3,
  BETA: 1,
  /** Share of the new raw confidence taken each frame, for the on-screen quality dots. */
  CONF_SMOOTHING: 0.3,
  /**
   * Backlit / dark (a silhouette): the model finds the body but at confidence ~0.3–0.5, so with SEEN = 0.5 the whole
   * body read as "nobody" and the referee got empty frames. Low mode: SEEN_LOW instead. On when the lighting check says
   * so, or by itself when the key joints' raw confidence (smoothed, LOW_SMOOTHING per frame) sits between LOW_MIN and
   * SEEN. The referee's own checks then decide (they relax only the arm joints, never the walking checks).
   */
  // Defaults for the pure tests; the app passes core config's SUPPORT.TRACK.RELAX_VIS_DROP and LOW_VIS_MIN (landmarker.ts).
  SEEN_LOW: 0.3,
  LOW_MIN: 0.25,
  LOW_SMOOTHING: 0.05,
  /** Auto low mode turns on under LOW_ON and off again at SEEN (hysteresis). */
  LOW_ON: 0.45,
} as const;

/** BlazePose left/right pairs (left index, right index): shoulders … foot tips. */
export const PAIRS: readonly [number, number][] = [[11, 12], [13, 14], [15, 16], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]];

export type Tracked = {
  /** Cleaned landmarks, original picture. null = nobody (and nothing recent to hold). */
  marks: Mark[] | null;
  /** Indices filled in from the other side (not seen by the model). */
  inferred: Set<number>;
  /** Smoothed raw confidence per landmark (what the model actually saw), for the quality dots. */
  conf: number[];
  /** True while a jump to another body is being held back. */
  holdingJump: boolean;
};

type Joint = { x: number; y: number; z: number; dx: number; dy: number; t: number; seenT: number; vis: number };

const alpha = (cutoff: number, dt: number) => { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); };

const centre = (m: readonly Mark[], aspect: number, seenAt: number = TRACK.SEEN) => {
  let x = 0, y = 0, n = 0;
  for (const i of KEY_JOINTS) if (m[i].visibility >= seenAt) { x += m[i].x * aspect; y += m[i].y; n++; }
  return n ? [x / n, y / n] : null;
};
/** Shoulder-mid to hip-mid length, in picture heights, using the better side of each pair. */
export function torso(m: readonly Mark[], aspect: number, seenAt: number = TRACK.SEEN): number | null {
  const best = (a: number, b: number) => (m[a].visibility >= m[b].visibility ? m[a] : m[b]);
  const s = best(11, 12), h = best(23, 24);
  if (s.visibility < seenAt || h.visibility < seenAt) return null;
  return Math.hypot((s.x - h.x) * aspect, s.y - h.y) || null;
}

/**
 * `low.light`: the lighting check says backlit / too dark (see TRACK.SEEN_LOW). `low.seen` / `low.min`: the thresholds
 * (core config SUPPORT.TRACK.RELAX_VIS_DROP / LOW_VIS_MIN).
 */
/**
 * `smooth: false`: step 3 is skipped (the joint takes the model's value as it is). The camera screen does that
 * because the shared steady filter in core (median spike guard + one-euro + bone check) smooths every joint once;
 * smoothing twice would add lag. Steps 1, 2, 4 and 5 still run.
 */
export function createLandmarkFilter(aspect: () => number, lowOpts: { light?: () => boolean; seen?: number; min?: number; smooth?: boolean } = {}) {
  const lowLight = lowOpts.light ?? (() => false), SEEN_LOW = lowOpts.seen ?? TRACK.SEEN_LOW, LOW_MIN = lowOpts.min ?? TRACK.LOW_MIN;
  const smooth = lowOpts.smooth ?? true;
  const joints: (Joint | null)[] = [];
  let rawConf: number | null = null;
  let low = false, autoLow = false;
  let conf: number[] = [];
  let ref: { c: number[]; size: number; t: number } | null = null; // the body we are following
  let jumpSince: number | null = null;
  let lastOut: Mark[] | null = null;

  const reset = () => { joints.length = 0; ref = null; jumpSince = null; };

  return {
    reset,
    /** One frame. `raw` = model landmarks mapped to the original picture (null = nobody found). `t` in ms. */
    push(raw: readonly Mark[] | null, t: number): Tracked {
      const a = aspect();
      // Confidence for the dots follows what the model really saw.
      if (raw) conf = raw.map((m, i) => (conf[i] ?? m.visibility) + TRACK.CONF_SMOOTHING * (m.visibility - (conf[i] ?? m.visibility)));
      else conf = conf.map((c) => c * (1 - TRACK.CONF_SMOOTHING));

      // Low mode (backlit / dark): the key joints' own confidence, smoothed.
      if (raw) {
        const kv = KEY_JOINTS.map((i) => raw[i]?.visibility ?? 0).sort((p, q) => p - q)[Math.floor(KEY_JOINTS.length / 2)];
        const prev = rawConf ?? TRACK.SEEN; // starts as "normal": low mode needs the confidence to stay low a while
        rawConf = prev + TRACK.LOW_SMOOTHING * (kv - prev);
      }
      const auto = rawConf !== null && rawConf >= LOW_MIN && rawConf < (autoLow ? TRACK.SEEN : TRACK.LOW_ON);
      autoLow = auto;
      low = lowLight() || auto;
      const SEEN = low ? SEEN_LOW : TRACK.SEEN;
      // 1. Whole-pose jump check against the body we follow.
      let holdingJump = false;
      if (raw) {
        const c = centre(raw, a, SEEN), size = torso(raw, a, SEEN);
        if (ref && c && size && t - ref.t < 1000) {
          const moved = Math.hypot(c[0] - ref.c[0], c[1] - ref.c[1]) / ref.size;
          const ratio = Math.max(size / ref.size, ref.size / size);
          if (moved > TRACK.JUMP_MOVE || ratio > TRACK.JUMP_SCALE) {
            jumpSince ??= t;
            if (t - jumpSince < TRACK.JUMP_HOLD_MS) holdingJump = true;
            else reset(); // it stayed: a real move (or a real swap, which the referee's anti-cheat then sees)
          } else jumpSince = null;
        }
        if (!holdingJump && c && size) ref = { c, size, t };
      }

      const size = ref?.size ?? 0.3;
      const marks: Mark[] = [];
      const n = raw?.length ?? joints.length;
      if (!n) { lastOut = null; return { marks: null, inferred: new Set(), conf, holdingJump }; }
      const stillBody = raw && !holdingJump;
      for (let i = 0; i < n; i++) {
        const m = stillBody ? raw![i] : null;
        let j = joints[i] ?? null;
        const seen = m && m.visibility >= SEEN;
        if (seen && j) {
          // 2. One joint teleporting while the rest is steady: hold it back briefly.
          const jump = Math.hypot((m.x - j.x) * a, m.y - j.y) / size;
          if (jump > TRACK.JOINT_JUMP && t - j.seenT < TRACK.JOINT_HOLD_MS) { marks.push(fade(j, t, i)); continue; }
        }
        if (seen) {
          if (!j || t - j.t > TRACK.HOLD_MS * 2 || !smooth) {
            j = { x: m.x, y: m.y, z: m.z, dx: 0, dy: 0, t, seenT: t, vis: m.visibility };
          } else {
            // 3. One-euro smoothing, per axis.
            const dt = Math.max((t - j.t) / 1000, 1e-3);
            const ad = alpha(1, dt);
            const dx = j.dx + ad * ((m.x - j.x) / dt - j.dx), dy = j.dy + ad * ((m.y - j.y) / dt - j.dy);
            const cx = TRACK.MIN_CUTOFF + TRACK.BETA * Math.abs(dx) * a, cy = TRACK.MIN_CUTOFF + TRACK.BETA * Math.abs(dy);
            j = { x: j.x + alpha(cx, dt) * (m.x - j.x), y: j.y + alpha(cy, dt) * (m.y - j.y), z: j.z + 0.5 * (m.z - j.z), dx, dy, t, seenT: t, vis: m.visibility };
          }
          joints[i] = j;
          marks.push({ x: j.x, y: j.y, z: j.z, visibility: j.vis });
        } else if (j && t - j.seenT <= TRACK.HOLD_MS) {
          marks.push(fade(j, t, i)); // 4. short dropout: keep the last place
        } else {
          joints[i] = null;
          marks.push(m ? { ...m } : { x: 0, y: 0, z: 0, visibility: 0 });
        }
      }
      if (!marks.some((m) => m.visibility >= SEEN)) { lastOut = null; return { marks: null, inferred: new Set(), conf, holdingJump }; }
      // 5. Side-on: fill the hidden far side from the near side.
      const inferred = fillHiddenSide(marks, a);
      lastOut = marks;
      return { marks, inferred, conf, holdingJump };

      function fade(j: Joint, now: number, i: number): Mark {
        const age = Math.max(0, now - j.seenT);
        joints[i] = { ...j, t: now };
        // Fades from the last confidence to half of it over HOLD_MS.
        return { x: j.x, y: j.y, z: j.z, visibility: j.vis * (1 - age / (2 * TRACK.HOLD_MS)) };
      }
    },
    get last() { return lastOut; },
    /** Low mode on (backlit / dark, or the body's confidence low): for the debug view. */
    get low() { return low; },
  };
}

/**
 * When the body is side-on and one side of a pair is seen while the other is not, puts the hidden joint where the
 * seen one is (side-on, the far limb sits behind the near one). Mutates `marks`; returns the filled indices.
 * Not done when the body faces the camera: there the two sides are apart and copying would be wrong.
 */
export function fillHiddenSide(marks: Mark[], aspect: number): Set<number> {
  const out = new Set<number>();
  const size = torso(marks, aspect);
  if (!size) return out;
  const [ls, rs] = [marks[11], marks[12]];
  const sideOn = Math.hypot((ls.x - rs.x) * aspect, ls.y - rs.y) / size < TRACK.SIDE_ON;
  if (!sideOn) return out;
  for (const [l, r] of PAIRS) {
    const [lv, rv] = [marks[l].visibility, marks[r].visibility];
    const [seen, hidden] = lv >= TRACK.SEEN && rv < TRACK.SEEN ? [l, r] : rv >= TRACK.SEEN && lv < TRACK.SEEN ? [r, l] : [-1, -1];
    if (seen < 0) continue;
    marks[hidden] = { ...marks[seen], visibility: Math.min(TRACK.INFERRED_VIS, marks[seen].visibility) };
    out.add(hidden);
  }
  return out;
}
