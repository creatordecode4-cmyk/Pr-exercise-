// Lunges with the phone CLOSE and low (feet, often knees, out of the picture): SYNTHETIC scenarios for the torso-drop
// counter (support/torso-drop.ts). Stick bodies in metres through cycle-cam's camera, run like the web app (candidates
// -> body tracker -> session). They show the rules work as meant, NOT that real cameras behave like this.
// CLI report: node packages/core/referee/tests/lunge-close.ts
import { createSession, REFEREES, type Frame, type Joint } from '../index.ts';
import { createBodyTracker } from '../support/person.ts';
import { shoot, type CamPose } from './cycle-cam.ts';
import { lungeBody, lungeSet, STAND_HIP, walkPast, type LungePlan } from './lunge-cam.ts';
import { rng } from './rep-synth.ts';

type P3 = [number, number, number];
/** Where a reverse lunge's standing feet are (lunge-cam: half a stride in front of the scene's centre), m. */
const STAND_Z = 0.85 / 2;
/** Phone in front of where the person stands: distance (m) and height (m), aimed at hip height. Portrait. */
export const front = (d: number, y: number, vfov = 69): CamPose => ({ pos: [0, y, STAND_Z + d], at: [0, 0.9, STAND_Z], vfov, aspect: 9 / 16 });

export const CLOSE_CAMS = {
  /** 0.9 m in front, on the floor-ish (0.5 m), tilted up: feet out of the picture. */
  low09: front(0.9, 0.5),
  /** 1.3 m in front, low (0.5 m). */
  low13: front(1.3, 0.5),
  /** 1.2 m in front at hip height: feet out. */
  hip12: front(1.2, 0.9),
  /** 1.5 m in front, low (0.45 m). */
  low15: front(1.5, 0.45),
  /** Far (2.8 m, feet in view): the usual counter must still be chosen. */
  far: front(2.8, 0.9),
};

/** Hide joints (visibility 0.05, no world point), like the detector does for joints out of the picture. */
export function mask(fs: Frame[], re: RegExp): Frame[] {
  return fs.map((f) => ({
    t: f.t,
    j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, re.test(k) ? [l![0], l![1], l![2], 0.05] : l])) as Frame['j'],
    ...(f.w ? { w: Object.fromEntries(Object.entries(f.w).filter(([k]) => !re.test(k))) as Frame['w'] } : {}),
  }));
}

/** Every other frame (15 fps), timestamps jittered +-jit ms, now and then a repeated timestamp (camera clock). */
export function lowFps(fs: Frame[], seed = 7, jit = 12, keepEvery = 2): Frame[] {
  const n = rng(seed);
  let last = -Infinity;
  return fs.filter((_, i) => i % keepEvery === 0).map((f, i) => {
    let t = Math.round(f.t + jit * n());
    if (i % 17 === 5) t = last; // a repeated timestamp
    else t = Math.max(t, last + 1);
    last = t;
    return { ...f, t };
  });
}

/** Marching on the spot: knees up in turn, hips bob ~1 cm. */
export function march(secs: number, cam: CamPose, seed = 3): Frame[] {
  const n = rng(seed), out: Frame[] = [];
  const m = Math.round(secs * 30);
  for (let k = 0; k < m; k++) {
    const ph = Math.sin((2 * Math.PI * 1.6 * k) / 30);
    const b = lungeBody(0, 0, 0, 'left', 0.53) as Partial<Record<Joint, P3>>;
    for (const s of ['left', 'right'] as const) {
      const lift = Math.max(0, s === 'left' ? ph : -ph); // 0..1
      const hip = b[`${s}_hip`]!;
      const a = (lift * 70 * Math.PI) / 180; // thigh up to 70 degrees forward
      const knee: P3 = [hip[0], hip[1] - 0.45 * Math.cos(a), hip[2] + 0.45 * Math.sin(a)];
      b[`${s}_knee`] = knee;
      b[`${s}_ankle`] = [knee[0], knee[1] - 0.45, knee[2]];
    }
    for (const k2 of Object.keys(b) as Joint[]) b[k2] = [b[k2]![0], b[k2]![1] - 0.01 * Math.abs(ph), b[k2]![2]];
    out.push(shoot(k * 33.3, b as never, { cam, seed }, n));
  }
  return out;
}

/** Runs frames like the web app. */
export function play(fs: Frame[], aspect = 9 / 16, sensorPitch: number | null = null) {
  const s = createSession(REFEREES.reverse_lunge, aspect, { support: true, anyAngle: true });
  s.setCameraPitch(sensorPitch);
  const tr = createBodyTracker();
  for (const f of fs) { const o = tr.push([f], f.t); if (s.push(o.frame).armed) tr.arm(); }
  const reps = s.finish().reps;
  const debug = s.live.debug ?? {};
  return { reps, counted: reps.filter((r) => r.valid).length, decisions: s.decisions, mode: (debug as Record<string, unknown>).lunge_mode ?? null };
}

export type Case = { name: string; frames: () => Frame[]; expect: number; reps: number; pitch?: number };
const set = (p: LungePlan, cam: CamPose, o: { seed?: number; jitter?: number; no3d?: boolean } = {}) =>
  lungeSet(p, { cam, seed: o.seed ?? 2, jitter: o.jitter, no3d: o.no3d });

export const CASES: Case[] = [
  { name: 'low 0.9 m, feet out, 6 reverse lunges', frames: () => set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.low09), expect: 6, reps: 6, pitch: 24 },
  { name: 'low 0.9 m, no tilt sensor: waits (stand up straight), 6', frames: () => set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.low09), expect: 0, reps: 0 },
  { name: 'low 1.3 m, feet out, 6 reverse lunges', frames: () => set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.low13), expect: 6, reps: 6 },
  { name: 'low 1.5 m, feet out, 6 reverse lunges', frames: () => set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.low15), expect: 6, reps: 6 },
  { name: 'hip 1.2 m, feet out, 6 reverse lunges', frames: () => set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.hip12), expect: 6, reps: 6 },
  { name: 'far, ankles masked (torso mode), 6', frames: () => mask(set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.far), /ankle|heel|foot/), expect: 6, reps: 6 },
  { name: 'far, knees + ankles masked (torso only), 6', frames: () => mask(set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.far), /knee|ankle|heel|foot/), expect: 6, reps: 6 },
  { name: 'low 1.3 m, knees masked too, 6', frames: () => mask(set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.low13), /knee|ankle|heel|foot/), expect: 6, reps: 6 },
  { name: 'low 1.3 m, 2D only (no 3D), 6', frames: () => set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.low13, { no3d: true }), expect: 6, reps: 6 },
  { name: 'low 1.3 m, shallow (hips 0.78 m), 3', frames: () => set({ kind: 'reverse', reps: 3, depth: 0.78 }, CLOSE_CAMS.low13), expect: 3, reps: 3 },
  { name: 'low 1.3 m, 5 s pause at the bottom, 3', frames: () => set({ kind: 'reverse', reps: 3, bottomHold: 5 }, CLOSE_CAMS.low13), expect: 3, reps: 3 },
  { name: 'low 1.3 m, 15 fps, ts jitter, noise 0.01, 6', frames: () => lowFps(set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.low13, { jitter: 0.01 })), expect: 6, reps: 6 },
  { name: 'low 1.3 m, 20 fps-ish, noise 0.02, 6', frames: () => lowFps(set({ kind: 'reverse', reps: 6 }, CLOSE_CAMS.low13, { jitter: 0.02, seed: 5 }), 9, 8, 3).concat(), expect: 6, reps: 6 },
  // Phantoms: none of these is a lunge.
  { name: 'low 1.3 m, squat (no step), knees seen', frames: () => set({ kind: 'split', reps: 4, stride: 0.0 }, CLOSE_CAMS.low13), expect: 0, reps: 0 },
  { name: 'low 1.3 m, step back and in, no bend', frames: () => set({ kind: 'reverse', reps: 4, depth: STAND_HIP - 0.04 }, CLOSE_CAMS.low13), expect: 0, reps: 0 },
  { name: 'low 0.9 m, step back and in, no bend', frames: () => set({ kind: 'reverse', reps: 4, depth: STAND_HIP - 0.04 }, CLOSE_CAMS.low09), expect: 0, reps: 0, pitch: 24 },
  { name: 'low 0.9 m, step back and in, knees masked', frames: () => mask(set({ kind: 'reverse', reps: 4, depth: STAND_HIP - 0.04 }, CLOSE_CAMS.low09), /knee|ankle|heel|foot/), expect: 0, reps: 0, pitch: 24 },
  { name: 'far, feet masked, squat (no step), knees seen', frames: () => mask(set({ kind: 'split', reps: 4, stride: 0 }, CLOSE_CAMS.far), /ankle|heel|foot/), expect: 0, reps: 0 },
  // The rep right after a 1 s loss is voided by the session's existing out-of-frame rule (every exercise): 5, never 7.
  { name: 'low 1.3 m, person lost 1 s after rep 3, 6 (5 count)', frames: () => set({ kind: 'reverse', reps: 6, lostAfter: 3, lostSecs: 1 }, CLOSE_CAMS.low13), expect: 5, reps: 6 },
  { name: 'hip 1.2 m, someone walking past, 5 s', frames: () => walkPast(5, { cam: CLOSE_CAMS.hip12 }), expect: 0, reps: 0 },
  // A FORWARD lunge toward a close phone grows the torso in the picture: rejected by the L growth rule (spec 15).
  { name: 'low 1.3 m, forward lunges toward the phone (rejected)', frames: () => set({ kind: 'forward', reps: 4 }, { pos: [0, 0.5, -STAND_Z + 1.3], at: [0, 0.9, -STAND_Z], vfov: 69, aspect: 9 / 16 }), expect: 0, reps: 4 },
  { name: 'low 1.3 m, marching on the spot 8 s', frames: () => march(8, CLOSE_CAMS.low13), expect: 0, reps: 0 },
  { name: 'hip 1.2 m, marching on the spot 8 s', frames: () => march(8, CLOSE_CAMS.hip12), expect: 0, reps: 0 },
];

/** counted / missed / phantom / double for one case. "double" = more counted than performed. */
export function score(c: Case) {
  const r = play(c.frames(), 9 / 16, c.pitch ?? null);
  const missed = Math.max(0, c.expect - r.counted);
  const extra = Math.max(0, r.counted - c.expect);
  return { ...r, missed, phantom: c.expect === 0 ? r.counted : 0, double: c.expect > 0 ? extra : 0 };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('case | mode | counted/expected | missed | phantom | double | reasons');
  for (const c of CASES) {
    const s = score(c);
    const reasons = [...new Set(s.decisions.filter((d) => d.kind !== 'counted').map((d) => `${d.kind}: ${d.reason}`))].join('; ');
    console.log(`${c.name} | ${s.mode} | ${s.counted}/${c.expect} | ${s.missed} | ${s.phantom} | ${s.double} | ${reasons}`);
  }
}
