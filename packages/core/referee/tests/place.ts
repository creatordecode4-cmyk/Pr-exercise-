import type { Frame, Landmark } from '../types.ts';

export const ASPECT = 16 / 9; // landscape phone

/** Synthetic fixtures are in body units. Place the whole set inside a camera image (x 0..ASPECT, y 0..1). */
export function place(frames: Frame[], dx = 0, dy = 0): Frame[] {
  const all = frames.flatMap((f) => Object.values(f.j) as Landmark[]);
  const [x0, x1] = [Math.min(...all.map((l) => l[0])), Math.max(...all.map((l) => l[0]))];
  const [y0, y1] = [Math.min(...all.map((l) => l[1])), Math.max(...all.map((l) => l[1]))];
  const s = Math.min(0.8 / (y1 - y0), (ASPECT * 0.8) / (x1 - x0));
  const ox = (ASPECT - s * (x1 - x0)) / 2 - s * x0 + dx;
  const oy = (1 - s * (y1 - y0)) / 2 - s * y0 + dy;
  return frames.map((f) => ({
    t: f.t,
    j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, [l[0] * s + ox, l[1] * s + oy, l[2], l[3]]])),
  }));
}
