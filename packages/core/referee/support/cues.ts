// Weak knee push-up cues in the close / upper-body view. LOGGED ONLY, never judged: the legs are not in the picture
// there, so nothing here can tell a knee push-up from a full one yet. The numbers go into the "Save landmarks" file,
// one entry per rep, so a real separating signal can be looked for in recorded sets later.
//
// Ideas (all untested guesses): on the knees the body pivots at the knees, so the torso is steeper and shorter.
//   - noseShoulder: nose-to-shoulder-midpoint height / shoulder width. The head sits higher over a steeper torso.
//   - shoulderGrowth: how much wider the shoulders look at the bottom than at the top (closer to the lens).
//   - headWrist: how far the nose is above the wrists, per shoulder width (needs the wrists in the picture).
import type { Frame } from '../types.ts';
import { closeSizes, type ScaleView } from './close.ts';

export type KneeCues = {
  rep: number;
  view: ScaleView;
  noseShoulderTop: number | null;
  noseShoulderBottom: number | null;
  shoulderGrowth: number | null;
  headWristTop: number | null;
  headWristBottom: number | null;
};

type Sample = { shY: number; shoulders: number | null; noseShoulder: number | null; headWrist: number | null };

/** Frames kept per rep (about 13 s at 30 fps); older ones are dropped. */
const MAX_SAMPLES = 400;
const r3 = (v: number | null) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);

/** One per set. Feed the genuinely-seen frames of the close / upper-body view; `take` when a rep is recorded. */
export function createCueLog() {
  let samples: Sample[] = [];
  const out: KneeCues[] = [];
  return {
    push(f: Frame) {
      const s = closeSizes(f);
      if (s.shY === null) return;
      const w = s.shoulders;
      const wrists = [f.j.left_wrist, f.j.right_wrist].filter((l): l is NonNullable<typeof l> => !!l && l[3] >= 0.5);
      const wristY = wrists.length ? wrists.reduce((a, l) => a + l[1], 0) / wrists.length : null;
      samples.push({
        shY: s.shY,
        shoulders: w,
        noseShoulder: s.noseY !== null && w ? (s.shY - s.noseY) / w : null,
        headWrist: s.noseY !== null && wristY !== null && w ? (wristY - s.noseY) / w : null,
      });
      if (samples.length > MAX_SAMPLES) samples.shift();
    },
    /** A rep was recorded (number `rep`, in `view`): the cues of its frames since the last rep. */
    take(rep: number, view: ScaleView): KneeCues | null {
      if (!samples.length) return null;
      // Top = shoulders highest in the picture (smallest y), bottom = lowest.
      const top = samples.reduce((a, b) => (b.shY < a.shY ? b : a));
      const bottom = samples.reduce((a, b) => (b.shY > a.shY ? b : a));
      const cue: KneeCues = {
        rep, view,
        noseShoulderTop: r3(top.noseShoulder),
        noseShoulderBottom: r3(bottom.noseShoulder),
        shoulderGrowth: r3(top.shoulders && bottom.shoulders ? bottom.shoulders / top.shoulders - 1 : null),
        headWristTop: r3(top.headWrist),
        headWristBottom: r3(bottom.headWrist),
      };
      out.push(cue);
      samples = [];
      return cue;
    },
    /** Leaving the view: frames since the last rep belong to no rep. */
    reset() { samples = []; },
    get all(): KneeCues[] { return out.map((c) => ({ ...c })); },
  };
}
