// Not sticking to objects (#33). Real feedback: the stick figure sometimes moved onto a fridge or a table next to the
// user and stayed there. MediaPipe in VIDEO mode keeps tracking the region it had, so once it slips onto an object it
// can stay. Three defences here (pure, unit-tested; the web adds a second pose slot and fresh detections):
//
//  - plausibility(frame): does this pose look like a person? Bone lengths a person has (world metres), left / right
//    alike, no knee bent the wrong way, a torso of human size and shape in the picture, enough joints really seen;
//  - createPersonLock(): once counting is armed, the person's place and size are remembered. A pose that jumps away
//    in one frame, or that is far from where the person was, is not them: the frame is dropped (the referee sees
//    "nobody") and after LOST_MS the screen says "I lost you". The person coming back is picked up again;
//  - pickPose(candidates): with two poses from the model, the one that is the locked person (or, before a lock, the
//    most person-like) wins, so a fridge or someone else never takes the only slot.
// Thresholds: config.ts PERSON. Synthetic data only.
import type { Frame, Joint, Vec } from '../types.ts';
import { SUPPORT } from './config.ts';
import { createSteady } from './steady.ts';
import { UPPER_PAIRS, createChirality } from './chirality.ts';

const C = () => SUPPORT.PERSON;
const DEG = 180 / Math.PI;

/** Shown while the locked person is lost: nothing is counted. */
export const LOST_MESSAGE = 'I lost you, step back into view';
/** Shown once per set when the figure keeps jumping to something else. */
export const OBJECTS_TIP = 'Keep objects like a fridge or table out of the picture, and make sure only you are in view';

type V2 = [number, number];
/** The 12 core joints for the lock layer's "enough of the body seen" check. */
const CORE: readonly Joint[] = ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
  'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
const seenAt = (f: Frame, k: Joint, v = 0.5) => { const p = f.j[k]; return p && p[3] >= v ? p : null; };
const mid = (a: readonly number[] | null, b: readonly number[] | null): V2 | null =>
  a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a ? [a[0], a[1]] : b ? [b[0], b[1]] : null;
const d2 = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const d3 = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const KEY: readonly Joint[] = ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist',
  'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];

/** Body centre (shoulder and hip midpoints) and torso length, in picture units. null = no torso seen. */
export function bodyPlace(f: Frame): { c: V2; size: number } | null {
  const s = mid(seenAt(f, 'left_shoulder'), seenAt(f, 'right_shoulder'));
  const h = mid(seenAt(f, 'left_hip'), seenAt(f, 'right_hip'));
  if (!s || !h) return null;
  const size = d2(s, h);
  return size > 0 ? { c: [(s[0] + h[0]) / 2, (s[1] + h[1]) / 2], size } : null;
}

export type Plausibility = { score: number; why: string[] };

/**
 * 0..1: how much this pose looks like a person. Each failed check takes off a share; `why` names them (debug, log).
 * A pose with no torso at all scores 0.
 */
export function plausibility(f: Frame): Plausibility {
  const c = C(), why: string[] = [];
  let score = 1;
  const hit = (amount: number, reason: string) => { score -= amount; why.push(reason); };
  const place = bodyPlace(f);
  const seen = KEY.filter((k) => seenAt(f, k)).length / KEY.length;
  if (!place) return { score: 0, why: ['no torso'] };
  if (seen < c.SEEN_SHARE) hit(0.5, `only ${Math.round(seen * 100)}% of the joints seen`);
  // A torso of human size and shape in the picture.
  if (place.size < c.TORSO_MIN || place.size > c.TORSO_MAX) hit(0.5, `torso ${place.size.toFixed(2)} of the picture`);
  const ls = seenAt(f, 'left_shoulder'), rs = seenAt(f, 'right_shoulder');
  if (ls && rs && d2(ls, rs) / place.size > c.WIDTH_PER_TORSO_MAX) hit(0.4, 'shoulders too wide for the torso');
  // Hips as wide as the shoulders' limit too: a box (a fridge's corners) is wide at the top and the bottom alike.
  const lh = seenAt(f, 'left_hip'), rh = seenAt(f, 'right_hip');
  if (lh && rh && d2(lh, rh) / place.size > c.WIDTH_PER_TORSO_MAX) hit(0.3, 'hips too wide for the torso');
  // Bones in the picture no longer than a person's (per torso length): only without world points (a phone on the
  // floor looking up makes the near legs look long; the world lengths below do not have that problem).
  for (const s of ['left', 'right'] as const) {
    const pairs: [keyof typeof c.BONE_MAX_PER_TORSO, Joint, Joint][] = [
      ['upper_arm', `${s}_shoulder`, `${s}_elbow`], ['forearm', `${s}_elbow`, `${s}_wrist`],
      ['thigh', `${s}_hip`, `${s}_knee`], ['shin', `${s}_knee`, `${s}_ankle`]];
    for (const [id, a, b] of pairs) {
      const p = seenAt(f, a), q = seenAt(f, b);
      if (!f.w && p && q && d2(p, q) / place.size > c.BONE_MAX_PER_TORSO[id]) hit(0.3, `${s} ${id} too long`);
    }
    // Knee bent against the toes (the leg folding backwards), side-on where the foot shows the way.
    const h = seenAt(f, `${s}_hip`), k = seenAt(f, `${s}_knee`), a = seenAt(f, `${s}_ankle`), toe = seenAt(f, `${s}_foot_index`);
    if (h && k && a && toe) {
      const ax = a[0] - h[0], ay = a[1] - h[1], L = Math.hypot(ax, ay);
      if (L > 0) {
        const kneeSide = (ax * (k[1] - h[1]) - ay * (k[0] - h[0])) / L; // knee off the hip-ankle line
        const toeSide = ax * (toe[1] - a[1]) - ay * (toe[0] - a[0]);
        const bend = Math.asin(Math.min(1, Math.abs(kneeSide) / Math.max(d2(h, k), 1e-6))) * DEG;
        if (toeSide !== 0 && Math.sign(kneeSide) !== Math.sign(toeSide) && bend > c.KNEE_BACK_DEG) hit(0.4, `${s} knee bent backwards`);
      }
    }
  }
  // World points (metres): bones a person has, left and right alike.
  const w = f.w;
  if (w) {
    const W = (k: Joint) => (seenAt(f, k) ? w[k] ?? null : null);
    const B = c.BONES_M;
    const bone = (a: Joint, b: Joint) => { const p = W(a), q = W(b); return p && q ? d3(p, q) : null; };
    const lens: Record<string, [number | null, number | null]> = {
      upper_arm: [bone('left_shoulder', 'left_elbow'), bone('right_shoulder', 'right_elbow')],
      forearm: [bone('left_elbow', 'left_wrist'), bone('right_elbow', 'right_wrist')],
      thigh: [bone('left_hip', 'left_knee'), bone('right_hip', 'right_knee')],
      shin: [bone('left_knee', 'left_ankle'), bone('right_knee', 'right_ankle')],
      torso: [bone('left_shoulder', 'left_hip'), bone('right_shoulder', 'right_hip')],
      shoulders: [bone('left_shoulder', 'right_shoulder'), null],
    };
    for (const [id, [l, r]] of Object.entries(lens)) {
      const [lo, hi] = B[id as keyof typeof B];
      if ([l, r].some((v) => v !== null && (v < lo || v > hi))) hit(0.25, `${id} not a person's length`);
      if (l !== null && r !== null && Math.max(l, r) / Math.max(Math.min(l, r), 1e-6) > c.SYMMETRY) hit(0.25, `${id} left and right differ`);
    }
  }
  return { score: Math.max(0, Math.round(score * 100) / 100), why };
}

export type LockState = 'searching' | 'locked' | 'lost' | 'not_person';

/** How near a pose is to the lock: centre distance per locked torso, and size ratio (>= 1). */
function distance(lock: { c: V2; size: number }, p: { c: V2; size: number }) {
  return { moved: d2(lock.c, p.c) / lock.size, ratio: Math.max(p.size / lock.size, lock.size / p.size) };
}

/**
 * Remembers the person once armed (lock(true)). push(frame) returns the frame to use: the same frame, or an empty one
 * when the pose is not the person (jumped away, far away, or not a person at all).
 */
export function createPersonLock() {
  let lock: { c: V2; size: number } | null = null;
  let armed = false;
  let state: LockState = 'searching';
  let badRun = 0;
  let lastOk: number | null = null; // last frame accepted as the person (locked)
  let backSince: number | null = null; // lost: a candidate near the last place since
  let prev: { c: V2; size: number } | null = null; // last accepted place (for the one-frame jump check)
  let prevT: number | null = null; // when `prev` was taken
  let rejectRun = 0; // locked: frames rejected in a row
  let episodes = 0, inEpisode = false;
  let lastScore: Plausibility = { score: 0, why: [] };

  const empty = (t: number): Frame => ({ t, j: {} });
  const episode = (bad: boolean) => { if (bad && !inEpisode) episodes++; inEpisode = bad; };

  return {
    get state() { return state; },
    get locked() { return lock !== null; },
    get place() { return lock; },
    /** Lost / not-a-person episodes in this set (for the one-time tip). */
    get episodes() { return episodes; },
    get score() { return lastScore; },
    /** Locked and the frames keep being rejected: this many in a row (the tracker re-seeds at RESEED_FRAMES). */
    get rejectRun() { return rejectRun; },
    /** Counting armed (true): lock onto the person now seen. false (set over): let go. */
    arm(on: boolean) { armed = on; if (!on) { lock = null; state = 'searching'; prev = null; } },
    /** How well a candidate fits: plausibility, minus a share for being away from the lock (pickPose). */
    fit(f: Frame): number {
      const p = plausibility(f).score, place = bodyPlace(f);
      if (!place) return Object.keys(f.j).length ? 0 : -1;
      // Before the lock: the one followed so far wins a tie (continuity).
      const ref = lock ?? prev;
      if (!ref) return p;
      const { moved, ratio } = distance(ref, place);
      return p - 0.4 * Math.min(2, moved) - 0.6 * Math.min(1, ratio - 1);
    },
    push(f: Frame): Frame {
      const c = C(), t = f.t;
      const pl = plausibility(f);
      lastScore = pl;
      const place = bodyPlace(f);
      const nobody = Object.keys(f.j).length === 0 || !place;
      badRun = !nobody && pl.score < c.MIN_SCORE ? badRun + 1 : 0;
      const notPerson = badRun >= c.BAD_FRAMES;
      if (notPerson) {
        state = lock && state === 'lost' ? 'lost' : 'not_person';
        episode(true);
        return empty(t);
      }
      if (!lock) {
        episode(false);
        state = 'searching';
        if (!nobody && pl.score >= c.MIN_SCORE) {
          // One-frame jump check even before the lock (a pose leaping onto an object).
          if (prev && place) {
            const { moved, ratio } = distance(prev, place);
            if (moved > c.JUMP || ratio > c.SCALE) { prev = place; return empty(t); }
          }
          prev = place;
          if (armed && place) { lock = { ...place }; state = 'locked'; lastOk = t; prevT = t; rejectRun = 0; }
        }
        return nobody || pl.score < c.MIN_SCORE ? (nobody ? f : empty(t)) : f;
      }
      // Locked. No torso in view (close to the phone, hips out of the picture): the shoulders near the locked place
      // are enough (the lock cannot check more); anything else in the picture is not taken for the person.
      if (!place && Object.keys(f.j).length) {
        const sh = mid(seenAt(f, 'left_shoulder'), seenAt(f, 'right_shoulder'));
        if (sh && state !== 'lost' && d2(sh, lock.c) <= c.REACQUIRE * lock.size) { lastOk = t; return f; }
      }
      const ok = !nobody && pl.score >= c.MIN_SCORE && place !== null && (() => {
        const ref = state === 'lost' ? lock! : prev ?? lock!;
        const { moved, ratio } = distance(ref, place);
        if (state === 'lost') return moved <= c.REACQUIRE && ratio <= c.SCALE;
        // Frame to frame (the lock layer): the hip centre moves under STEP_JUMP torso lengths per frame (frames counted
        // at 30 fps, at most STEP_FRAMES), the size changes under STEP_SCALE, and enough core joints are seen.
        const frames = prevT === null ? 1 : Math.min(c.STEP_FRAMES, Math.max(1, (t - prevT) / 33.3));
        const core = CORE.filter((k) => seenAt(f, k)).length;
        return moved <= Math.min(c.JUMP, c.STEP_JUMP * frames) && ratio <= Math.min(c.SCALE, 1 + (c.STEP_SCALE - 1) * frames) && core >= c.MIN_CORE;
      })();
      if (state === 'lost') {
        if (ok) {
          backSince ??= t;
          if (t - backSince >= c.REACQUIRE_MS) { state = 'locked'; backSince = null; prev = place; prevT = t; rejectRun = 0; lastOk = t; episode(false); return f; }
        } else backSince = null;
        if (lastOk !== null && t - lastOk > c.RELEASE_MS) { lock = null; state = 'searching'; prev = null; }
        return empty(t);
      }
      if (ok && place) {
        lastOk = t;
        prev = place; prevT = t; rejectRun = 0;
        lock = { c: [lock.c[0] + c.FOLLOW * (place.c[0] - lock.c[0]), lock.c[1] + c.FOLLOW * (place.c[1] - lock.c[1])], size: lock.size + c.FOLLOW * (place.size - lock.size) };
        state = 'locked';
        episode(false);
        return f;
      }
      rejectRun++;
      if (lastOk !== null && t - lastOk > c.LOST_MS) { state = 'lost'; episode(true); }
      return empty(t);
    },
  };
}

export type PersonLock = ReturnType<typeof createPersonLock>;

/**
 * How many different people the model's poses show (camera coach: "only one person, please"). A pose counts when it
 * looks like a person (plausibility >= MIN_SCORE) and its torso centre is more than SAME_PERSON torso lengths from
 * every pose already counted: the model often returns the same body twice, slightly shifted, or a second pose on part
 * of the same body.
 */
export function countPeople(cands: readonly Frame[]): number {
  const c = C();
  const seen: { c: V2; size: number }[] = [];
  const ranked = cands.map((f) => ({ f, p: plausibility(f).score })).filter((x) => x.p >= c.MIN_SCORE).sort((a, b) => b.p - a.p);
  for (const { f } of ranked) {
    const place = bodyPlace(f);
    if (!place) continue;
    if (seen.some((o) => d2(o.c, place.c) / Math.max(o.size, place.size) <= c.SAME_PERSON)) continue;
    seen.push(place);
  }
  return seen.length;
}

/** Index of the candidate that is the person: the locked one, else the most person-like. -1 = none. */
export function pickPose(cands: readonly Frame[], lock: PersonLock): number {
  let best = -1, bestFit = -Infinity;
  cands.forEach((f, i) => {
    const fit = lock.fit(f);
    if (fit > bestFit) { bestFit = fit; best = i; }
  });
  return bestFit < 0 ? -1 : best;
}

export type TrackOut = {
  /** The frame for the referee: steadied (counting filter), or empty when it is not the person. */
  frame: Frame;
  /** The same pose before the counting filter (lock-checked, labels fixed): what the drawn skeleton filters itself (overlay.ts). */
  shown: Frame;
  state: LockState;
  /** Which candidate was used (-1 = none). */
  picked: number;
  score: Plausibility;
  /** A line for the screen while the person is lost (null otherwise). */
  message: string | null;
  /** True once per set, when the tip about objects in the picture should show. */
  tip: boolean;
};

/**
 * The whole path a pose takes before the referee (web app, and the tests): pick the person among the candidates,
 * check it is them (lock), then steady it. `arm(true)` when counting is armed.
 */
export function createBodyTracker() {
  const lock = createPersonLock();
  const steady = createSteady();
  // Left / right of the upper body kept consistent before smoothing (a back view can flip the labels; the median would
  // smear a flip). The legs are left alone (they really cross, see UPPER_PAIRS).
  const chir = createChirality(UPPER_PAIRS);
  let tipShown = false;
  let lastRedetect: number | null = null, badSince: number | null = null;
  return {
    lock,
    steady,
    /**
     * Should the caller run a fresh full-picture detection this frame (IMAGE mode, no tracking box)? Every
     * REDETECT_MS, and sooner when the pose has looked wrong for REDETECT_BAD_MS or the person is lost. Calling it
     * with true counts as one re-detection (the clock restarts).
     */
    wantRedetect(t: number): boolean {
      const c = C();
      const bad = lock.state === 'lost' || lock.state === 'not_person' || (lock.score.why.length > 0 && lock.score.score < c.MIN_SCORE);
      badSince = bad ? badSince ?? t : null;
      const due = lastRedetect === null ? false : t - lastRedetect >= c.REDETECT_MS;
      // Lock layer: RESEED_FRAMES rejected in a row = the tracker is stuck on something else: re-seed now (the
      // smoothing state is dropped too), at most once per REDETECT_BAD_MS.
      const stuck = lock.rejectRun >= c.RESEED_FRAMES && (lastRedetect === null || t - lastRedetect >= c.REDETECT_BAD_MS);
      if (stuck) steady.reset();
      const urgent = stuck || (badSince !== null && t - badSince >= c.REDETECT_BAD_MS && (lastRedetect === null || t - lastRedetect >= c.REDETECT_BAD_MS));
      if (lastRedetect === null) lastRedetect = t;
      if (due || urgent) { lastRedetect = t; return true; }
      return false;
    },
    /** Counting armed: lock onto the person (only engages; the lock lets go by itself after RELEASE_MS lost). */
    arm() { if (!lock.locked) lock.arm(true); },
    /** A new set. */
    reset() { lock.arm(false); steady.reset(); chir.reset(); tipShown = false; lastRedetect = null; badSince = null; },
    push(cands: readonly Frame[], t: number): TrackOut {
      const i = pickPose(cands, lock);
      const raw = i >= 0 ? cands[i] : { t, j: {} };
      const checked = lock.push({ ...raw, t });
      const shown = checked.j && Object.keys(checked.j).length ? chir.push(checked) : checked;
      const frame = steady.push(shown);
      const tip = !tipShown && lock.episodes >= C().TIP_AFTER;
      if (tip) tipShown = true;
      return { frame, shown, state: lock.state, picked: i, score: lock.score, message: lock.state === 'lost' ? LOST_MESSAGE : null, tip };
    },
  };
}
