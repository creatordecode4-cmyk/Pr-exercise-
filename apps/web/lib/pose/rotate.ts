// Horizontal-body fix. Pose models are trained mostly on upright people and lose a body lying across the picture
// (push-ups, planks). So when the body looks horizontal, or the model is unsure, we also try the frame turned
// 90° each way, map the points back, and keep the turn whose key joints the model sees best.
// Pure maths and decisions (no MediaPipe, no DOM), so it is unit-tested.

/** Degrees the picture is turned clockwise before the model sees it. */
export type Rot = 0 | 90 | -90;
export const ROTATIONS: readonly Rot[] = [0, 90, -90];

/** A model landmark: x, y normalised to the image it was found in (0..1), z on the x scale, visibility 0..1. */
export type Mark = { x: number; y: number; z: number; visibility: number };

/** Size of the picture the model sees for an original `w`×`h` picture turned by `rot`. */
export const rotatedSize = (w: number, h: number, rot: Rot): [number, number] => (rot === 0 ? [w, h] : [h, w]);

/**
 * Maps a landmark found in the turned picture back to the original picture.
 * Clockwise 90: original pixel (X, Y) lands at (H − Y, X), so x = v, y = 1 − u.
 * Anticlockwise 90: (X, Y) lands at (Y, W − X), so x = 1 − v, y = u.
 * z is scaled by the turned picture's width (H), so it is rescaled to the original width (W).
 * `aspect` = original width / height.
 */
export function unrotate(m: Mark, rot: Rot, aspect: number): Mark {
  if (rot === 0) return m;
  const z = m.z / aspect; // z·H/W
  return rot === 90
    ? { x: m.y, y: 1 - m.x, z, visibility: m.visibility }
    : { x: 1 - m.y, y: m.x, z, visibility: m.visibility };
}

/** A world landmark: metres, camera axes of the picture the model saw (x right, y down, z away), hips at 0. */
export type WorldMark = { x: number; y: number; z: number };

/**
 * World landmarks found in a turned picture, put back on the original camera's axes. Only directions turn
 * (metres stay metres): clockwise 90 means the turned x axis is the original's -y, the turned y is the original x.
 */
export function unrotateWorld(m: WorldMark, rot: Rot): WorldMark {
  if (rot === 0) return m;
  return rot === 90 ? { x: m.y, y: -m.x, z: m.z } : { x: -m.y, y: m.x, z: m.z };
}

/** The opposite: where an original-picture point lands in the turned picture (used by tests and the draw step). */
export function rotatePoint(m: Mark, rot: Rot, aspect: number): Mark {
  if (rot === 0) return m;
  const z = m.z * aspect;
  return rot === 90
    ? { x: 1 - m.y, y: m.x, z, visibility: m.visibility }
    : { x: m.y, y: 1 - m.x, z, visibility: m.visibility };
}

/** BlazePose indices of the key joints the referee needs: shoulders, elbows, wrists, hips, knees, ankles. */
export const KEY_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28] as const;

/**
 * How well the model sees the body: for each key joint pair the better side counts (side-on, the far side is
 * hidden by design), averaged over the six pairs. 0 when nobody is found.
 */
export function keyScore(marks: readonly Mark[] | null | undefined): number {
  if (!marks || marks.length < 29) return 0;
  let sum = 0;
  for (let i = 0; i < KEY_JOINTS.length; i += 2) {
    sum += Math.max(marks[KEY_JOINTS[i]].visibility, marks[KEY_JOINTS[i + 1]].visibility);
  }
  return sum / (KEY_JOINTS.length / 2);
}

/** True when the shoulder→hip line runs more across the picture than up/down (a lying body). Original-picture marks. */
export function looksHorizontal(marks: readonly Mark[] | null | undefined, aspect: number): boolean {
  if (!marks || marks.length < 29) return false;
  const mid = (a: Mark, b: Mark) => [((a.x + b.x) / 2) * aspect, (a.y + b.y) / 2];
  const s = mid(marks[11], marks[12]), h = mid(marks[23], marks[24]);
  return Math.abs(h[0] - s[0]) > Math.abs(h[1] - s[1]);
}

export const ROTATION = {
  /** Frames between checks of the other turns. */
  EVERY: 30,
  /** Below this key-joint score the current turn is "unsure" and gets checked too, even for an upright body. */
  UNSURE: 0.7,
  /** Below this the body is as good as lost: check again three times as often. */
  LOST: 0.4,
  /** A turn must beat the current one by this much… */
  MARGIN: 0.08,
  /** …and the current turn must be unsure (below UNSURE), unless the new one wins by this much. A confident pose is
   *  kept: on real photos a turned picture sometimes scores a little higher with joints in the wrong places. */
  BIG_MARGIN: 0.2,
  /** …in this many checks in a row before we switch (no flicker). */
  CONFIRM: 2,
} as const;

export type RotationChooser = {
  readonly current: Rot;
  /** Call once per frame with the current turn's score and the body's direction. Returns true when a check should start. */
  tick(score: number, horizontal: boolean): boolean;
  /** Result of one check: the score of every turn, each found on its own (single-picture mode), same frame or close. */
  decide(scores: Partial<Record<Rot, number>>): Rot;
};

/**
 * Keeps the chosen turn steady: other turns are only tried every EVERY frames (sooner when the body is lost), and
 * one only takes over after beating the current turn by MARGIN in CONFIRM checks in a row.
 */
export function createRotationChooser(opts: Partial<Record<keyof typeof ROTATION, number>> = {}): RotationChooser {
  const o = { ...ROTATION, ...opts };
  let current: Rot = 0;
  let since = 0; // frames since the last check
  let leader: Rot | null = null, wins = 0;
  return {
    get current() { return current; },
    tick(score, horizontal) {
      since++;
      const every = score < o.LOST ? Math.ceil(o.EVERY / 3) : o.EVERY;
      if (since < every || (!horizontal && score >= o.UNSURE)) return false;
      since = 0;
      return true;
    },
    decide(scores) {
      const base = scores[current] ?? 0;
      let best: Rot = current, top = base;
      for (const r of ROTATIONS) {
        const s = scores[r];
        if (r !== current && s !== undefined && s > top) { best = r; top = s; }
      }
      if (best !== current && top >= base + (base < o.UNSURE ? o.MARGIN : o.BIG_MARGIN)) {
        wins = leader === best ? wins + 1 : 1;
        leader = best;
        if (wins >= o.CONFIRM) { current = best; leader = null; wins = 0; }
      } else { leader = null; wins = 0; }
      return current;
    },
  };
}
