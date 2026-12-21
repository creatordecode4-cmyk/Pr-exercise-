// Synthetic stress for the referee test harness: the same clip with detector noise, missing landmarks, an uneven
// frame rate, a mirrored picture or a faster / slower tempo. Pure and seeded: the same seed gives the same frames.
// Used by tests/stress.test.ts and tools/eval.ts. Never changes how reps are judged.
import type { Frame, Joint, Landmark } from './types.ts';

/** Seeded uniform 0..1 (mulberry32). */
export function uniform(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded standard normal (Box-Muller). */
export function gauss(seed: number): () => number {
  const u = uniform(seed);
  return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
}

const mapJoints = (f: Frame, fn: (k: Joint, l: Landmark) => Landmark | null): Frame => {
  const j: Frame['j'] = {};
  for (const [k, l] of Object.entries(f.j) as [Joint, Landmark][]) {
    const v = fn(k, l);
    if (v) j[k] = v;
  }
  return { t: f.t, j };
};

/** Gaussian jitter on x and y, `sigma` in picture heights (0.004 is about 4 px on a 1080 px tall picture). */
export function addNoise(frames: readonly Frame[], sigma: number, seed: number): Frame[] {
  const n = gauss(seed);
  return frames.map((f) => mapJoints(f, (_, l) => [l[0] + sigma * n(), l[1] + sigma * n(), l[2], l[3]]));
}

/** Each landmark goes missing (as when the detector has no answer) with probability `p`. */
export function dropout(frames: readonly Frame[], p: number, seed: number): Frame[] {
  const u = uniform(seed);
  return frames.map((f) => mapJoints(f, (_, l) => (u() < p ? null : l)));
}

/**
 * An uneven frame rate between `minFps` and `maxFps`: each next frame is taken a random 1000/maxFps..1000/minFps ms
 * after the last one (frames in between are skipped, as a busy phone does). The source should be at least `maxFps`.
 */
export function fpsJitter(frames: readonly Frame[], seed: number, minFps = 15, maxFps = 30): Frame[] {
  if (!frames.length) return [];
  const u = uniform(seed);
  const lo = 1000 / maxFps, hi = 1000 / minFps;
  const out: Frame[] = [frames[0]];
  let next = frames[0].t + lo + (hi - lo) * u();
  // A small tolerance: 30 fps source times are rounded to whole ms.
  for (const f of frames.slice(1)) if (f.t >= next - 1) { out.push(f); next = f.t + lo + (hi - lo) * u(); }
  return out;
}

const SWAP = (k: Joint): Joint =>
  (k.startsWith('left_') ? k.replace('left_', 'right_') : k.startsWith('right_') ? k.replace('right_', 'left_') : k) as Joint;

/** The picture flipped left-right (x -> aspect - x), left and right body points swapped, as a mirrored camera sees it. */
export function mirror(frames: readonly Frame[], aspect: number): Frame[] {
  return frames.map((f) => {
    const j: Frame['j'] = {};
    for (const [k, l] of Object.entries(f.j) as [Joint, Landmark][]) j[SWAP(k)] = [aspect - l[0], l[1], l[2], l[3]];
    return { t: f.t, j };
  });
}

/** The same movement faster (factor < 1) or slower (> 1): every time stretched from the first frame. */
export function tempo(frames: readonly Frame[], factor: number): Frame[] {
  const t0 = frames[0]?.t ?? 0;
  return frames.map((f) => ({ t: Math.round(t0 + (f.t - t0) * factor), j: f.j }));
}

export type StressKind = 'noise' | 'dropout' | 'fps' | 'mirror' | 'faster' | 'slower';

/** The standard stress set the harness runs per clip (seeded, so a run is repeatable). */
export function stressVariants(frames: readonly Frame[], aspect: number, seed = 1): { kind: StressKind; frames: Frame[] }[] {
  return [
    { kind: 'noise', frames: addNoise(frames, 0.004, seed) },
    { kind: 'dropout', frames: dropout(frames, 0.1, seed) },
    { kind: 'fps', frames: fpsJitter(frames, seed) },
    { kind: 'mirror', frames: mirror(frames, aspect) },
    { kind: 'faster', frames: tempo(frames, 0.8) },
    { kind: 'slower', frames: tempo(frames, 1.2) },
  ];
}
