// Pull-ups with the phone BEHIND the user, on the floor, tilted UP (tests/pullup-back-low.test.ts and the report
// below). SYNTHETIC: tests/cycle-cam.ts bodies through a pinhole camera; label swaps and flicker imitate a detector
// that sees a back. Run the report: node --experimental-strip-types referee/tests/back-low.ts
import { BACK_CAMS, PULL_TOP, cameraSet, runCam, type Plan, type Rep, type Shot } from './cycle-cam.ts';

export const VARIANTS: Record<string, Omit<Shot, 'cam'>> = {
  clean: { ears: true },
  swapped: { ears: true, swap: true },
  flicker: { ears: true, flip: 0.2 },
  armsFlip: { ears: true, flip: 0.2, flipArms: true },
  noisy: { ears: true, jitter: 0.006, worldJitter: 0.02 },
  backlit: { ears: true, dim: { lo: 0.35, hi: 0.65, flicker: 0.3 } },
};

export type Case = { name: string; reps: Rep[]; plan?: Plan; want: number };
export const CASES: Case[] = [
  { name: '4 clean', reps: [{}, {}, {}, {}], want: 4 },
  { name: '3 shallow back-to-back', reps: [0, 1, 2].map(() => ({ top: PULL_TOP + 25, bottom: 150, rest: 0.15, hold: 0.1 })), want: 3 },
  { name: 'walking about first, then 4', reps: [{}, {}, {}, {}], plan: { walk: 4 }, want: 4 },
  { name: 'walking in front, no reps', reps: [], plan: { walk: 5, settle: 4 }, want: 0 },
  { name: 'someone walks between, no reps', reps: [], plan: { settle: 6, passer: { at: 2, dur: 1.5 } }, want: 0 },
  { name: 'phone adjusted while hanging', reps: [], plan: { settle: 6, phoneAt: 2, phoneShift: [0.1, 0.05, 0.1] }, want: 0 },
  { name: 'getting on and off, no reps', reps: [], plan: { stand: 3, settle: 0.5 }, want: 0 },
  { name: 'tracking lost 0.2 s after rep 2', reps: [{}, { lost: 0.2 }, {}, {}], want: 4 },
  { name: 'tracking lost 1 s after rep 2', reps: [{}, { lost: 1 }, {}, {}], want: 4 },
];

export function play(cam: string, variant: string, c: Case, seed: number) {
  const C = BACK_CAMS[cam];
  const frames = cameraSet('pullup', c.reps, { cam: C, seed, ...VARIANTS[variant] }, c.plan ?? {});
  const r = runCam('pullup', frames, C.aspect ?? 9 / 16);
  const counted = r.reps.filter((x) => x.valid).length;
  // Phantom: any attempt beyond the reps done (counted or not); missed: reps done but not counted.
  const phantom = Math.max(0, r.reps.length - c.reps.length);
  const missed = Math.max(0, c.reps.length - counted);
  return { counted, missed, phantom, attempts: r.reps.length, r, frames };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seeds = [1, 2, 3];
  for (const c of CASES) {
    console.log(`\n${c.name} (want ${c.want} each, ${seeds.length} seeds)`);
    for (const cam of Object.keys(BACK_CAMS)) {
      const row = Object.keys(VARIANTS).map((v) => {
        let cnt = 0, miss = 0, ph = 0;
        for (const s of seeds) { const o = play(cam, v, c, s); cnt += o.counted; miss += o.missed; ph += o.phantom; }
        return `${v} ${cnt}/${miss}/${ph}`;
      });
      console.log(`  ${cam.padEnd(10)} counted/missed/phantom: ${row.join('  ')}`);
    }
  }
}
