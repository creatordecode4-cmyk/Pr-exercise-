// Left / right labels kept consistent over time.
//
// A pose detector looking at someone's BACK (phone behind them) often labels the body as if it faced the camera, and
// it can flip one pair (both elbows, both wrists) or the whole body for a frame or two. Everything that tracks a
// joint over time (the body-scale glitch check, hand motion, smoothing, the drawn figure) would see those flips as
// joints jumping the shoulder width. Here each left/right pair is matched to where its two joints were last seen:
// when the swapped match is clearly nearer, the pair's labels (and world points) are swapped back. Which side is
// called "left" then stays whatever it was first: the counters only use symmetric signals, never the side's name.
import { SUPPORT } from './config.ts';
import type { Frame, Joint, Landmark, Vec } from '../types.ts';

const C = () => SUPPORT.CHIRALITY;
export const ALL_PAIRS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'foot_index', 'eye', 'ear'] as const;
/**
 * Upper body only. The legs are left as the detector says: side-on, walking or lunging, the legs really do pass each
 * other in the picture, and matching them by position would swap a real crossing.
 */
export const UPPER_PAIRS = ['shoulder', 'elbow', 'wrist', 'eye', 'ear'] as const;
type Part = (typeof ALL_PAIRS)[number];
type V2 = [number, number];
const d2 = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** pairs: which left/right pairs to keep consistent (default all; pull-ups and dips). */
export function createChirality(pairs: readonly Part[] = ALL_PAIRS) {
  const last = new Map<Joint, { p: V2; t: number }>();
  let swaps = 0;
  return {
    /** Swaps done so far (debug). */
    get swaps() { return swaps; },
    /** Which pairs were swapped on the last frame (debug, trace). */
    lastSwapped: [] as string[],
    push(f: Frame): Frame {
      const c = C(), t = f.t;
      const seen = (l: Landmark | undefined): V2 | null => (l && l[3] >= c.SEEN ? [l[0], l[1]] : null);
      const was = (k: Joint): V2 | null => { const m = last.get(k); return m && t - m.t <= c.MEMORY_MS ? m.p : null; };
      const j: Frame['j'] = { ...f.j };
      const w: Frame['w'] = f.w ? { ...f.w } : undefined;
      const swapped: string[] = [];
      for (const part of pairs) {
        const L = `left_${part}` as Joint, R = `right_${part}` as Joint;
        const a = seen(f.j[L]), b = seen(f.j[R]), pa = was(L), pb = was(R);
        if (!pa || !pb || d2(pa, pb) < c.MIN_APART || (!a && !b)) continue;
        // Kept vs swapped: distance of each seen joint to where its (kept / swapped) label was.
        let keep = 0, swap = 0;
        if (a) { keep += d2(a, pa); swap += d2(a, pb); }
        if (b) { keep += d2(b, pb); swap += d2(b, pa); }
        if (swap < c.SWAP_RATIO * keep) {
          [j[L], j[R]] = [f.j[R], f.j[L]];
          if (w) [w[L], w[R]] = [f.w![R] as Vec | undefined, f.w![L] as Vec | undefined];
          swapped.push(part);
        }
      }
      for (const [k, l] of Object.entries(j) as [Joint, Landmark][]) { const p = seen(l); if (p) last.set(k, { p, t }); }
      if (swapped.length) swaps++;
      this.lastSwapped = swapped;
      const out: Frame = { t, j };
      if (w) out.w = w;
      return out;
    },
    reset() { last.clear(); swaps = 0; },
  };
}
