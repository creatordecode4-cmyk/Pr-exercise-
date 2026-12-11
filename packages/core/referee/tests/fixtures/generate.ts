// SYNTHETIC landmark sequences, NOT real camera recordings.
// A stick-figure model (limb lengths in metres, y down) moved through each exercise, plus seeded
// Gaussian noise to imitate pose-detector jitter. Deterministic: same output every run.
// Replace / extend with real recorded sets in the camera phase.
//
// Regenerate: node --experimental-strip-types packages/core/referee/tests/fixtures/generate.ts

import type { Frame, Joint, Landmark } from '../../types.ts';

export const FPS = 20;
const DT = 1000 / FPS;
const RAD = Math.PI / 180;

/** Seeded PRNG (mulberry32) + Box-Muller, so noise is identical on every run. */
function noise(seed: number, sigma: number) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => sigma * Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
}

type Pt = [number, number, number];
type Pose = Partial<Record<Joint, Pt>>;

function toFrame(t: number, pose: Pose, vis: (j: Joint) => number, n: () => number): Frame {
  const j: Frame['j'] = {};
  for (const [name, p] of Object.entries(pose) as [Joint, Pt][]) {
    const r = (v: number) => Math.round((v + n()) * 1000) / 1000;
    j[name] = [r(p[0]), r(p[1]), r(p[2]), vis(name)] as Landmark;
  }
  return { t: Math.round(t), j };
}

/** Value moving top -> bottom -> top over one rep (cosine ease), u in 0..1. */
const ease = (top: number, bottom: number, u: number) => top - ((top - bottom) * (1 - Math.cos(2 * Math.PI * u))) / 2;

// ---------- push-up (side view, camera sees the left side best) ----------

/** seconds: how long the down-and-up takes (default 1.6). */
export type PushupRep = { bottom: number; top?: number; sag?: number; seconds?: number };

function pushupPose(elbowDeg: number, sag: number): Pose {
  const L1 = 0.3, L2 = 0.27; // upper arm, forearm
  const wrist: [number, number] = [1.4, 0];
  const d = Math.sqrt(L1 * L1 + L2 * L2 - 2 * L1 * L2 * Math.cos(elbowDeg * RAD)); // wrist-shoulder
  const shoulder: [number, number] = [wrist[0], wrist[1] - d];
  const alpha = Math.acos((L2 * L2 + d * d - L1 * L1) / (2 * L2 * d)); // angle at wrist
  const elbow: [number, number] = [wrist[0] - L2 * Math.sin(alpha), wrist[1] - L2 * Math.cos(alpha)];
  const ankle: [number, number] = [0, -0.08];
  const along = (t: number, drop: number): [number, number] => [
    shoulder[0] + t * (ankle[0] - shoulder[0]),
    shoulder[1] + t * (ankle[1] - shoulder[1]) + drop,
  ];
  const hip = along(0.4, sag);
  const knee = along(0.7, sag * 0.5);
  const pose: Pose = { nose: [shoulder[0] + 0.18, shoulder[1] + 0.04, 0] };
  for (const [side, z] of [['left', -0.18], ['right', 0.18]] as const) {
    pose[`${side}_shoulder`] = [shoulder[0], shoulder[1], z];
    pose[`${side}_elbow`] = [elbow[0], elbow[1], z];
    pose[`${side}_wrist`] = [wrist[0], wrist[1], z];
    pose[`${side}_hip`] = [hip[0], hip[1], z * 0.8];
    pose[`${side}_knee`] = [knee[0], knee[1], z * 0.6];
    pose[`${side}_ankle`] = [ankle[0], ankle[1], z * 0.5];
  }
  return pose;
}

const sideVis = (j: Joint) => (j.startsWith('right_') ? 0.6 : 0.97); // far side is half hidden

export function pushupSet(reps: PushupRep[], seed = 1, sigma = 0.004, holdTop = 1): Frame[] {
  const n = noise(seed, sigma);
  const frames: Frame[] = [];
  let t = 0;
  const emit = (elbow: number, sag: number) => {
    frames.push(toFrame(t, pushupPose(elbow, sag), sideVis, n));
    t += DT;
  };
  const hold = (s: number, elbow: number, sag = 0) => { for (let i = 0; i < s * FPS; i++) emit(elbow, sag); };
  hold(holdTop, 172);
  let from = 172; // each descent starts where the last rep ended
  for (const r of reps) {
    const steps = 2 * Math.round(((r.seconds ?? 1.6) * FPS) / 2);
    const top = r.top ?? 172;
    // down from the previous top to bottom, then up to this rep's top (e.g. 135 = no lockout)
    for (let i = 0; i < steps / 2; i++) emit(ease(from, r.bottom, i / steps), r.sag ?? 0);
    for (let i = steps / 2; i < steps; i++) emit(ease(top, r.bottom, i / steps), r.sag ?? 0);
    hold(0.4, top);
    from = top;
  }
  hold(holdTop, 172);
  return frames;
}

/** Holds a fixed elbow angle with heavy noise. Used to show jitter cannot fake reps. */
export function pushupJitter(seed = 7): Frame[] {
  const n = noise(seed, 0.012); // about 3x normal detector noise
  const frames: Frame[] = [];
  let t = 0;
  const run = (s: number, f: (u: number) => number) => {
    const count = s * FPS;
    for (let i = 0; i < count; i++) {
      frames.push(toFrame(t, pushupPose(f(i / count), 0), sideVis, n));
      t += DT;
    }
  };
  run(3, () => 168); // shaky top
  run(1, (u) => 168 - u * 70); // one honest descent
  run(3, () => 98); // shaky hold right at the bottom threshold
  run(1, (u) => 98 + u * 72); // back up
  run(3, () => 170); // shaky top again
  return frames;
}

// ---------- plank (side view, forearm plank) ----------

export function plankHold(segments: { seconds: number; sag: number }[], seed = 11): Frame[] {
  const n = noise(seed, 0.004);
  const frames: Frame[] = [];
  let t = 0;
  for (const seg of segments) {
    for (let i = 0; i < seg.seconds * FPS; i++) {
      // forearm plank ~ elbow at 90°, shoulder low
      frames.push(toFrame(t, pushupPose(95, seg.sag), sideVis, n));
      t += DT;
    }
  }
  return frames;
}

// ---------- squat (built front-on, then turned to a SIDE view: x = forward, y down) ----------

export type SquatRep = { bottom: number; heelLift?: number };

function squatPose(kneeDeg: number, heelLift = 0): Pose {
  const shin = 0.45, thigh = 0.45, torso = 0.5;
  const bend = 180 - kneeDeg;
  const frac = bend / 140;
  const beta = bend * 0.3 * RAD; // shin leans forward
  const gamma = bend * 0.7 * RAD; // thigh tips back
  const lean = bend * 0.45 * RAD; // torso leans forward
  const pose: Pose = {};
  for (const [side, sx] of [['left', -1], ['right', 1]] as const) {
    const ankle: Pt = [sx * 0.15, -0.08, 0];
    const kneeX = sx * (0.15 + 0.02 * frac);
    const knee: Pt = [kneeX, ankle[1] - shin * Math.cos(beta), -shin * Math.sin(beta)];
    const hip: Pt = [sx * 0.12, knee[1] - thigh * Math.cos(gamma), knee[2] + thigh * Math.sin(gamma)];
    const lift = heelLift * frac;
    pose[`${side}_ankle`] = ankle;
    pose[`${side}_knee`] = knee;
    pose[`${side}_hip`] = hip;
    pose[`${side}_heel`] = [ankle[0], 0 - lift, 0.06];
    pose[`${side}_foot_index`] = [ankle[0], 0, -0.14];
    pose[`${side}_shoulder`] = [sx * 0.18, hip[1] - torso * Math.cos(lean), hip[2] - torso * Math.sin(lean)];
  }
  const ls = pose.left_shoulder as Pt;
  pose.nose = [0, ls[1] - 0.25, ls[2] - 0.05];
  // Turn to a side view: forward (-z) becomes +x, left/right becomes depth.
  for (const k of Object.keys(pose) as Joint[]) {
    const [x, y, z] = pose[k] as Pt;
    pose[k] = [-z, y, x];
  }
  return pose;
}

export function squatSet(reps: SquatRep[], seed = 3, sigma = 0.004): Frame[] {
  const n = noise(seed, sigma);
  const frames: Frame[] = [];
  let t = 0;
  const emit = (knee: number, r: SquatRep = { bottom: 175 }) => {
    frames.push(toFrame(t, squatPose(knee, r.heelLift), sideVis, n));
    t += DT;
  };
  for (let i = 0; i < FPS; i++) emit(175);
  for (const r of reps) {
    const steps = 2 * FPS;
    for (let i = 0; i < steps; i++) emit(ease(175, r.bottom, i / steps), r);
    for (let i = 0; i < 0.5 * FPS; i++) emit(175);
  }
  for (let i = 0; i < FPS; i++) emit(175);
  return frames;
}

// ---------- write the JSON fixtures ----------

const FIXTURES: Record<string, () => Frame[]> = {
  pushup_clean: () => pushupSet(Array.from({ length: 10 }, () => ({ bottom: 75 }))),
  pushup_half_reps: () => pushupSet(Array.from({ length: 5 }, () => ({ bottom: 125 })), 2),
  // 3 heavy sags (should not count), then 2 mild sags (count, lower form score)
  pushup_sagging_hips: () => pushupSet([0.14, 0.14, 0.14, 0.07, 0.07].map((sag) => ({ bottom: 75, sag })), 4),
  squat_clean: () => squatSet(Array.from({ length: 8 }, () => ({ bottom: 40 }))),
  // 2 shallow, then 2 with heels up (knees caving can't be seen from the side)
  squat_faults: () => squatSet([{ bottom: 95 }, { bottom: 95 },
    { bottom: 40, heelLift: 0.07 }, { bottom: 40, heelLift: 0.07 }], 5),
  jittery_noise: () => pushupJitter(),
  // 21 s good, then 7 s sagging
  plank_hold: () => plankHold([{ seconds: 21, sag: 0 }, { seconds: 7, sag: 0.14 }]),
};

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop() as string);
if (isMain) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = path.dirname(new URL(import.meta.url).pathname);
  for (const [name, build] of Object.entries(FIXTURES)) {
    const frames = build();
    // one frame per line: readable diffs, small files
    const body = `{"synthetic":true,"fps":${FPS},"frames":[\n${frames.map((f) => JSON.stringify(f)).join(',\n')}\n]}\n`;
    fs.writeFileSync(path.join(dir, `${name}.json`), body);
    console.log(`${name}.json  ${frames.length} frames  ${(body.length / 1024).toFixed(0)} KB`);
  }
}
