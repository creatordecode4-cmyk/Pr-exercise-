// Shared by the front-view counter tests (front-count.test.ts, front-legs.test.ts).
import { createFrontSession } from '../front-count.ts';
import type { Frame, Joint } from '../types.ts';
import { ASPECT, FRONT_CAMS, PHONE_CAMS, type FrontCam } from './pushup-synth.ts';

export const at = (c: FrontCam) => `${c.dist} m away, ${c.height} m high${c.aspect ? ', upright phone' : ''}`;
export function play(frames: readonly Frame[], aspect = ASPECT) {
  const s = createFrontSession(aspect);
  const lives = frames.map((f) => ({ t: f.t, ...s.push(f) }));
  return { lives, r: s.finish() };
}
export const counted = (frames: readonly Frame[], aspect = ASPECT) => play(frames, aspect).r.reps.filter((x) => x.valid).length;
export const reasons = (frames: readonly Frame[]) => play(frames).r.reps.map((x) => x.reason);
export const every = (n: number, frames: Frame[]) => frames.filter((_, i) => i % n === 0); // 30 fps / n
export const half = (frames: Frame[]) => every(2, frames);
export const LEGS = /knee|ankle|heel|foot/, LOWER = /hip|knee|ankle|heel|foot/;
export const ALL_CAMS = [...FRONT_CAMS, ...PHONE_CAMS];
export const without = (frames: Frame[], joint: Joint) => frames.map((f) => { const [x, y, z] = f.j[joint]!; return { t: f.t, j: { ...f.j, [joint]: [x, y, z, 0.2] } } as Frame; });

/** What a real phone sees when the legs are behind the body: nothing, or the pose model's unsure guess in a wrong place. */
export const UNSEEN: Record<string, Partial<FrontCam>> = {
  'legs missing': { hide: LEGS }, 'legs and hips missing': { hide: LOWER }, 'feet missing': { hide: /ankle|heel|foot/ },
  'guessed too high': { guess: { part: LOWER, sure: 0.6, by: [0.05, -0.15] } },
  'guessed too low': { guess: { part: LOWER, sure: 0.6, by: [0.02, 0.25] } },
  'knees guessed on the floor': { guess: { part: LEGS, sure: 0.65, by: [0, 0.1] } },
};
