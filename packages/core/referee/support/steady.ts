// A steadier skeleton (#33). Real feedback: "the stick figure jitters a lot and does not stay on the body; because of
// that counting is bad". Every landmark goes through this before counting AND drawing (the web app; the saved
// landmark file holds these steadied frames, so the replay tool sees what the counter saw):
//
//  1. bone lengths: upper arm, forearm, thigh and shin are learned from clearly seen frames. A frame where one of them
//     is far off (world: either way; picture: only longer, as a limb pointing at the camera looks short) makes the
//     far joint unreliable FOR THAT FRAME: it is held where it was instead of jumping;
//  2. a joint lost (not seen, or unreliable) keeps its last good place for up to HOLD_MS, its visibility fading
//     toward the "seen" limit, never past it, so the referee still treats it as seen for that short gap;
//  3. median of the last 3 values per coordinate (one wild frame never gets through);
//  4. a 1 Euro filter per coordinate on real timestamps (steady when still, quick when moving); low-visibility joints
//     are smoothed harder.
// Picture x, y, z and world x, y, z are all filtered. Pure: no DOM, unit-tested. Thresholds: config.ts STEADY.
import type { Frame, Joint, Landmark, Vec } from '../types.ts';
import { SUPPORT } from './config.ts';

const C = () => SUPPORT.STEADY;

/** One coordinate's 1 Euro filter (Casiez et al. 2012). */
function euro() {
  let x: number | null = null, dx = 0, t: number | null = null;
  const alpha = (cut: number, dt: number) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
  return {
    push(v: number, now: number, minCut: number, beta: number): number {
      if (x === null || t === null || now <= t) { x = v; t = now; dx = 0; return v; }
      const dt = (now - t) / 1000;
      t = now;
      dx += alpha(C().D_CUTOFF, dt) * ((v - x) / dt - dx);
      x += alpha(minCut + beta * Math.abs(dx), dt) * (v - x);
      return x;
    },
    reset() { x = null; t = null; dx = 0; },
  };
}

/**
 * Median of 3 (or fewer) values, per coordinate, used as a spike guard: a value further than `spike` from the median
 * of the last 3 is replaced by the median (one wild frame never gets through); otherwise the value passes as it is.
 * A plain median on every frame cost depth: on jittery synthetic reps it missed 18 of 96 runs' worth of reps against 2
 * without it (README), because it trims the bottom of every rep a little.
 */
function median3() {
  let buf: number[] = [];
  return {
    push(v: number, spike: number): number {
      buf.push(v);
      if (buf.length > C().MEDIAN) buf.shift();
      const s = [...buf].sort((a, b) => a - b);
      const m = s[Math.floor((s.length - 1) / 2 + 0.5)] ?? v;
      return Math.abs(v - m) > spike ? m : v;
    },
    reset() { buf = []; },
  };
}

/** One point: median then 1 Euro on each of 3 coordinates. */
function point(spike: number) {
  const med = [median3(), median3(), median3()], f = [euro(), euro(), euro()];
  return {
    push(p: readonly number[], t: number, minCut: number, beta: number): Vec {
      return [0, 1, 2].map((i) => f[i].push(med[i].push(p[i], spike), t, minCut, beta)) as Vec;
    },
    reset() { med.forEach((m) => m.reset()); f.forEach((e) => e.reset()); },
  };
}

/** Bones checked for length: [near joint, far joint]. The far joint is the one held when the length is off. */
export const BONES: readonly { id: 'upper_arm' | 'forearm' | 'thigh' | 'shin'; side: 'left' | 'right'; a: Joint; b: Joint }[] =
  (['left', 'right'] as const).flatMap((s) => [
    { id: 'upper_arm' as const, side: s, a: `${s}_shoulder` as Joint, b: `${s}_elbow` as Joint },
    { id: 'forearm' as const, side: s, a: `${s}_elbow` as Joint, b: `${s}_wrist` as Joint },
    { id: 'thigh' as const, side: s, a: `${s}_hip` as Joint, b: `${s}_knee` as Joint },
    { id: 'shin' as const, side: s, a: `${s}_knee` as Joint, b: `${s}_ankle` as Joint },
  ]);

const len = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const len2 = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** 2D torso length (shoulder mid to hip mid) in picture heights, from clearly seen joints only. */
function torso2d(j: Frame['j'], seen: number): number | null {
  const m = (a: Joint, b: Joint) => {
    const p = j[a], q = j[b];
    const P = p && p[3] >= seen ? p : null, Q = q && q[3] >= seen ? q : null;
    return P && Q ? [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2] : P ?? Q;
  };
  const s = m('left_shoulder', 'right_shoulder'), h = m('left_hip', 'right_hip');
  return s && h ? len2(s, h) || null : null;
}

type Held = { p: Landmark; w: Vec | null; seenT: number };

export type SteadyInfo = {
  /** Joints held this frame because their bone length was off. */
  boneHeld: Joint[];
  /** Joints held this frame because they were not seen (within HOLD_MS). */
  gapHeld: Joint[];
};

/**
 * One per set (or per person lock). push(frame) returns the steadied frame. `info` says what was held this frame.
 * An empty frame (nobody) still holds every joint up to HOLD_MS, then returns empty.
 */
export function createSteady() {
  const pic = new Map<Joint, ReturnType<typeof point>>();
  const wld = new Map<Joint, ReturnType<typeof point>>();
  const last = new Map<Joint, Held>();
  // Bone estimates: world metres and picture length per torso.
  const boneW = new Map<string, { v: number; n: number }>();
  const boneP = new Map<string, { v: number; n: number }>();
  let info: SteadyInfo = { boneHeld: [], gapHeld: [] };

  const learn = (m: Map<string, { v: number; n: number }>, key: string, v: number) => {
    const e = m.get(key);
    if (!e) { m.set(key, { v, n: 1 }); return; }
    e.n++;
    e.v += (e.n < C().BONE_MIN_FRAMES ? 1 / e.n : C().BONE_RATE) * (v - e.v);
  };
  const off = (m: Map<string, { v: number; n: number }>, key: string, v: number, longerOnly: boolean) => {
    const e = m.get(key);
    if (!e || e.n < C().BONE_MIN_FRAMES || e.v <= 0) return false;
    const r = v / e.v;
    return r > 1 + C().BONE_TOL || (!longerOnly && r < 1 - C().BONE_TOL);
  };

  return {
    get info() { return info; },
    reset() { pic.clear(); wld.clear(); last.clear(); boneW.clear(); boneP.clear(); },
    push(frame: Frame): Frame {
      const c = C(), t = frame.t;
      const j = frame.j, w = frame.w;
      const seen = (k: Joint) => { const p = j[k]; return !!p && p[3] >= c.SEEN; };
      // 1. Bone lengths: learn from clearly seen frames, flag the far joint of a bone that is far off.
      const T = torso2d(j, c.HIGH_VIS);
      const bad = new Set<Joint>();
      for (const b of BONES) {
        const pa = j[b.a], pb = j[b.b];
        if (!pa || !pb || pa[3] < c.SEEN || pb[3] < c.SEEN || bad.has(b.a)) continue;
        const key = `${b.side}_${b.id}`;
        const wa = w?.[b.a], wb = w?.[b.b];
        const wl = wa && wb ? len(wa, wb) : null;
        const pl = T ? len2(pa, pb) / T : null;
        const off3 = wl !== null && off(boneW, key, wl, false);
        const off2 = pl !== null && off(boneP, key, pl, true);
        if (off3 || off2) { bad.add(b.b); continue; }
        if (pa[3] >= c.HIGH_VIS && pb[3] >= c.HIGH_VIS) {
          if (wl !== null) learn(boneW, key, wl);
          if (pl !== null) learn(boneP, key, pl);
        }
      }
      const out: Frame = { t, j: {} };
      const outW: Partial<Record<Joint, Vec>> = {};
      const boneHeld: Joint[] = [], gapHeld: Joint[] = [];
      const names = new Set<Joint>([...Object.keys(j), ...last.keys()] as Joint[]);
      for (const k of names) {
        const p = j[k];
        const ok = seen(k) && !bad.has(k);
        let src: Landmark, srcW: Vec | null;
        if (ok) {
          src = p!;
          srcW = w?.[k] ?? null;
        } else {
          // 2. Lost or unreliable: hold the last good place for HOLD_MS (visibility fading toward SEEN).
          const h = last.get(k);
          if (h && t - h.seenT <= c.HOLD_MS) {
            const age = (t - h.seenT) / c.HOLD_MS;
            const vis = Math.max(c.SEEN, h.p[3] - (h.p[3] - c.SEEN) * age);
            out.j[k] = [h.p[0], h.p[1], h.p[2], vis];
            if (h.w) outW[k] = h.w;
            (bad.has(k) ? boneHeld : gapHeld).push(k);
            continue;
          }
          last.delete(k);
          pic.get(k)?.reset(); wld.get(k)?.reset();
          // Seen weakly (under SEEN) with nothing to hold: passed through as it is (the referee ignores it).
          if (p && !bad.has(k)) { out.j[k] = p; if (w?.[k]) outW[k] = w[k]!; }
          continue;
        }
        // 3 + 4. Median of 3, then 1 Euro (harder for low-visibility joints).
        const soft = src[3] < c.LOW_VIS ? c.LOW_VIS_CUT : 1;
        let f = pic.get(k);
        if (!f) { f = point(c.SPIKE); pic.set(k, f); }
        const sp = f.push(src, t, c.MIN_CUTOFF * soft, c.BETA * soft);
        const lm: Landmark = [sp[0], sp[1], sp[2], src[3]];
        out.j[k] = lm;
        let sw: Vec | null = null;
        if (srcW) {
          let g = wld.get(k);
          if (!g) { g = point(c.WORLD_SPIKE); wld.set(k, g); }
          sw = g.push(srcW, t, c.WORLD_MIN_CUTOFF * soft, c.WORLD_BETA * soft);
          outW[k] = sw;
        }
        last.set(k, { p: lm, w: sw, seenT: t });
      }
      if (w || Object.keys(outW).length) out.w = outW;
      info = { boneHeld, gapHeld };
      return out;
    },
  };
}
