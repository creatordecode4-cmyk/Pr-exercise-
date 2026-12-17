// Shared reads of a raw camera frame for setup checks and anti-cheat (not for judging form).
import { MIN_VISIBILITY } from './geometry.ts';
import type { Exercise, Frame, Joint, Landmark } from './types.ts';

/** Kept away from the image edge: landmarks this close are usually cut off or guessed. Image heights. */
export const EDGE_MARGIN = 0.02;

/**
 * The body parts an exercise reads, on one side (the side the camera sees best), plus the nose (unless `nose` is false:
 * pull-ups and dips, where the head leaves the top of the picture when filmed from below and is never seen from behind).
 */
export function keyJoints(ex: Exercise, frame: Frame, nose = true): Joint[] {
  const parts = [...new Set(ex.joints.map((j) => j.replace(/^(left|right)_/, '')))];
  const vis = (s: string) => parts.reduce((sum, p) => sum + (frame.j[`${s}_${p}` as Joint]?.[3] ?? 0), 0);
  const side = vis('left') >= vis('right') ? 'left' : 'right';
  const own = parts.map((p) => `${side}_${p}` as Joint);
  return nose ? ['nose', ...own] : own;
}

/** Inside the image, away from the edges. `aspect` = image width / height (x runs 0..aspect). */
export const inFrame = (l: Landmark, aspect: number) =>
  l[0] >= EDGE_MARGIN && l[0] <= aspect - EDGE_MARGIN && l[1] >= EDGE_MARGIN && l[1] <= 1 - EDGE_MARGIN;

/** Key landmarks of a frame, split by what is wrong with them. */
export function readKeys(ex: Exercise, frame: Frame, aspect: number, nose = true) {
  const keys = keyJoints(ex, frame, nose);
  const marks = keys.map((k) => frame.j[k]);
  const outside = keys.filter((_, i) => !marks[i] || !inFrame(marks[i]!, aspect));
  const unclear = keys.filter((_, i) => marks[i] && inFrame(marks[i]!, aspect) && marks[i]![3] < MIN_VISIBILITY);
  const conf = marks.map((m) => m?.[3] ?? 0);
  return {
    keys,
    outside,
    unclear,
    /** Lowest and mean detector confidence over the key joints. */
    min: Math.min(...conf),
    mean: conf.reduce((s, c) => s + c, 0) / conf.length,
  };
}

/** "left_ankle" -> "ankle", "foot_index" -> "toes". For messages. */
export const jointWord = (j: Joint) => j.replace(/^(left|right)_/, '').replace('foot_index', 'toes');

const SNAKE: Record<string, Joint> = {}; // cache: this runs for every joint of every camera frame
/** "leftFootIndex" -> "left_foot_index" for the joints the referee uses; others are dropped. */
const toJoint = (name: string): Joint | null => {
  if (name in SNAKE) return SNAKE[name];
  const s = name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  const j = (REFEREE_JOINTS as readonly string[]).includes(s) ? (s as Joint) : null;
  if (j) SNAKE[name] = j;
  return j;
};
/** Every joint the referee reads (recordings keep only these). */
export const REFEREE_JOINTS: readonly Joint[] = ['nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow',
  'left_wrist', 'right_wrist', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle',
  'left_heel', 'right_heel', 'left_foot_index', 'right_foot_index'];

/**
 * Camera output -> referee Frame.
 * `flat` is [x, y, z, visibility] per landmark, x and y 0..1 over the upright image, in the order of `names`
 * (MediaPipe camelCase names). x is multiplied by width/height so 1 unit is the same length on both axes.
 * Non-finite values (the detector had no answer) are dropped.
 */
/** Face points read only when asked (web: close mode reads the eyes, the back view the ears): fromFlat(..., FACE_JOINTS). */
export const FACE_JOINTS: readonly Joint[] = ['left_eye', 'right_eye', 'left_ear', 'right_ear'];

export function fromFlat(flat: ArrayLike<number>, names: readonly string[], aspect: number, t: number, extra: readonly Joint[] = []): Frame {
  const j: Frame['j'] = {};
  for (let i = 0; i < names.length && i * 4 + 3 < flat.length; i++) {
    let k = toJoint(names[i]);
    if (!k && extra.length) {
      const s = names[i].replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`) as Joint;
      if (extra.includes(s)) k = s;
    }
    if (!k) continue;
    const x = flat[i * 4], y = flat[i * 4 + 1], z = flat[i * 4 + 2], v = flat[i * 4 + 3];
    if ([x, y, z, v].every(Number.isFinite)) j[k] = [x * aspect, y, z, v];
  }
  return { t, j };
}

/**
 * THE one video-to-screen transform (the figure, the saved test frames and the corner markers all use it, so they can
 * never disagree). `fit`: 'cover' fills the view and crops the overflow (the camera preview's object-fit: cover),
 * 'contain' shows the whole picture with bars. `aspect` = image width / height. Returns screen px for a referee point
 * (x in 0..aspect, y in 0..1). `mirrored` (front camera previews are shown mirrored) is applied here, once: the figure
 * must not be mirrored again on top.
 */
export function videoToDisplay(aspect: number, viewW: number, viewH: number, mirrored: boolean, fit: 'cover' | 'contain' = 'cover') {
  const wider = aspect > viewW / viewH;
  const heightLeads = fit === 'cover' ? wider : !wider;
  const w = heightLeads ? viewH * aspect : viewW;
  const h = heightLeads ? viewH : viewW / aspect;
  const left = (viewW - w) / 2, top = (viewH - h) / 2;
  return (x: number, y: number): [number, number] => {
    const nx = x / aspect;
    return [left + (mirrored ? 1 - nx : nx) * w, top + y * h];
  };
}

/** The camera preview fills its view (object-fit: cover): videoToDisplay with fit 'cover'. */
export function coverProject(aspect: number, viewW: number, viewH: number, mirrored: boolean) {
  return videoToDisplay(aspect, viewW, viewH, mirrored, 'cover');
}
