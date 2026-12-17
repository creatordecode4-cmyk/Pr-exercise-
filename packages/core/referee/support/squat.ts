// Squats from the SIDE and from the FRONT (Dec 2026 feedback: side squats were miscounted, front squats counted
// nothing). One model per set turns each frame into one "knee angle" for the rep counter, from the best signal the
// camera gives right now:
//
//   side view, legs seen   2D hip-knee-ankle angle, cross-checked with the 3D world angle    exact
//   any view, 3D points    3D world hip-knee-ankle angle                                     good from the side
//   front view, knees seen how short the thigh (and shin) look against standing: a thigh    estimated
//                          bending toward the camera looks shorter from the front. This is the
//                          "knee height rises toward the hips" signal, and it does not move when
//                          the phone shakes (both ends of the thigh move together).
//   knees hidden           how far hips AND shoulders dropped below their standing height,  estimated
//                          per standing hip height (ankles seen: hip-to-ankle height instead,
//                          which a shaking phone does not change)
//
// Everything is measured against a STANDING BASELINE taken while the person stands still and upright (the first
// second, then refreshed at the top of each rep): torso length, shoulder width, thigh and shin heights, hip and
// shoulder height. Thresholds: config.ts SUPPORT.SQUAT_COUNT. Synthetic data only; check with real recordings.
import { angle, bestChain, dist } from '../geometry.ts';
import type { AngleSource, BodyView, Measure, PoseView, TrackedMeasure, Vec } from '../types.ts';
import { sideOn, torsoTilt, torsoTiltLevel } from './body.ts';
import { SUPPORT } from './config.ts';

const DEG = 180 / Math.PI;
const Q = () => SUPPORT.SQUAT_COUNT;

type Side = 'left' | 'right';
const SIDES: readonly Side[] = ['left', 'right'];

const mid = (a: Vec | null, b: Vec | null): Vec | null =>
  a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] : a ?? b;

/** Value at a share (0..1) of a sorted copy. */
function pct(xs: readonly number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

/** One frame's body numbers in the picture (y down). null fields = not seen. */
type Reading = {
  hipY: number | null; shY: number | null; T: number | null; width: number | null;
  thigh: Record<Side, number | null>; shin: Record<Side, number | null>; hipAnkle: number | null; upright: boolean;
};

function read(p: PoseView): Reading {
  const hip = mid(p.get('left_hip'), p.get('right_hip'));
  const sh = mid(p.get('left_shoulder'), p.get('right_shoulder'));
  const ls = p.get('left_shoulder'), rs = p.get('right_shoulder');
  const thigh = { left: null, right: null } as Record<Side, number | null>;
  const shin = { left: null, right: null } as Record<Side, number | null>;
  let hipAnkle: number | null = null;
  for (const s of SIDES) {
    const h = p.get(`${s}_hip`), k = p.get(`${s}_knee`), a = p.get(`${s}_ankle`);
    if (h && k) thigh[s] = k[1] - h[1];
    if (k && a) shin[s] = a[1] - k[1];
    if (h && a) hipAnkle = Math.max(hipAnkle ?? -Infinity, a[1] - h[1]);
  }
  const tilt = torsoTilt(p);
  return {
    hipY: hip?.[1] ?? null, shY: sh?.[1] ?? null,
    T: hip && sh ? dist(hip, sh) : null,
    width: ls && rs ? Math.hypot(ls[0] - rs[0], ls[1] - rs[1]) : null,
    thigh, shin, hipAnkle,
    upright: tilt !== null && tilt < SUPPORT.STANDING.UPRIGHT_DEG,
  };
}

/** Standing references: robust values over the last frames spent standing tall. */
function createBaseline() {
  const C = Q();
  const buf: Reading[] = [];
  let tops: number[] = []; // hip heights (y) of the last frames: the highest = standing
  let ready: Baseline | null = null;
  return {
    get value() { return ready; },
    /** Feed every frame; only standing-tall frames are kept. */
    push(r: Reading) {
      if (r.hipY === null || r.T === null || r.T <= 0) return;
      tops.push(r.hipY);
      if (tops.length > C.TOP_FRAMES) tops = tops.slice(-C.TOP_FRAMES);
      const highest = Math.min(...tops);
      // Standing tall: upright torso and hips near their highest (from the front a squat looks upright, but the hips
      // are low: those frames are left out).
      const T = ready?.T ?? r.T;
      if (!r.upright || r.hipY - highest > C.STAND_BAND * T) return;
      buf.push(r);
      if (buf.length > C.BASE_FRAMES_MAX) buf.shift();
      if (buf.length < C.BASE_FRAMES) return;
      const col = (f: (x: Reading) => number | null) => buf.map(f).filter((v): v is number => v !== null && Number.isFinite(v));
      const side = (f: (x: Reading) => Record<Side, number | null>) => ({
        left: pct(col((x) => f(x).left), 0.6), right: pct(col((x) => f(x).right), 0.6),
      });
      ready = {
        hipY: pct(col((x) => x.hipY), 0.4)!,
        shY: pct(col((x) => x.shY), 0.4),
        T: pct(col((x) => x.T), 0.5)!,
        width: pct(col((x) => x.width), 0.5),
        thigh: side((x) => x.thigh),
        shin: side((x) => x.shin),
        hipAnkle: pct(col((x) => x.hipAnkle), 0.6),
      };
    },
    reset() { buf.length = 0; tops = []; ready = null; },
  };
}

type Baseline = {
  hipY: number; shY: number | null; T: number; width: number | null;
  thigh: Record<Side, number | null>; shin: Record<Side, number | null>; hipAnkle: number | null;
};

export type SquatModel = ReturnType<typeof createSquatModel>;

/**
 * One per set. `kneeAngle` drives the rep counter (degrees, ~180 standing); `depth` is "hips vs knees" per thigh
 * (positive = hips below the knees, 0 = parallel, -1 = standing); `heelLift` is judged side-on only.
 */
export function createSquatModel() {
  const C = Q();
  const base = createBaseline();
  let view: BodyView | null = null, viewRun = 0;
  let lastDepth: number | null = null;
  let source: AngleSource | null = null;
  let lastOut: number | null = null, offset = 0;
  let hipHistory: number[] = []; // hip-drop samples (anti-shake median)

  /** Front or side, with hysteresis (VIEW_FRAMES in a row to change). */
  const viewOf = (p: PoseView): BodyView | null => {
    const now: BodyView | null = p.get('left_shoulder') || p.get('right_shoulder') ? (sideOn(p) ? 'side' : 'front') : null;
    if (now === null) return view;
    if (view === null) { view = now; return view; }
    viewRun = now === view ? 0 : viewRun + 1;
    if (viewRun >= C.VIEW_FRAMES) { view = now; viewRun = 0; }
    return view;
  };

  /** 2D side-on hip-knee-ankle angle of the more visible leg, and its depth. */
  const side2d = (p: PoseView) => {
    if (!sideOn(p)) return null;
    const ch = bestChain(p, ['hip', 'knee', 'ankle']);
    if (!ch) return null;
    const [h, k, a] = ch.pts;
    const thigh = dist(h, k);
    return { a: angle(h, k, a), depth: thigh > 0 ? (h[1] - k[1]) / thigh : null };
  };

  /** 3D world angle of the more visible leg (all three points seen and trusted). */
  const world = (p: PoseView) => {
    const ch = bestChain(p, ['hip', 'knee', 'ankle']);
    if (!ch) return null;
    const [h, k, a] = (['hip', 'knee', 'ankle'] as const).map((part) => p.world(`${ch.side}_${part}`));
    if (!h || !k || !a) return null;
    const thigh = dist(h, k);
    return { a: angle(h, k, a), depth: thigh > 0 ? (h[1] - k[1]) / thigh : null };
  };

  /**
   * Any view, knees seen: the thigh's (and shin's) height in the picture against standing. A thigh at angle phi from
   * vertical is cos(phi) as tall; so is a shin. Knee angle = 180 - thigh angle - shin angle. Shin hidden (loose
   * trousers): it takes SHIN_SHARE of the thigh's angle (adult squat geometry).
   */
  const legs = (r: Reading, b: Baseline) => {
    let best: { a: number; depth: number } | null = null;
    for (const s of SIDES) {
      const t = r.thigh[s], t0 = b.thigh[s];
      if (t === null || t0 === null || t0 < C.MIN_SEGMENT * b.T) continue;
      const ratio = Math.max(-1, Math.min(1, t / t0));
      const phi = Math.acos(ratio) * DEG;
      const sn = r.shin[s], s0 = b.shin[s];
      const psi = sn !== null && s0 !== null && s0 >= C.MIN_SEGMENT * b.T ? Math.acos(Math.max(0, Math.min(1, sn / s0))) * DEG : phi * C.SHIN_SHARE;
      const a = 180 - phi - psi;
      // The more bent leg wins (both legs bend together; the less bent one is usually the worse-tracked one).
      if (!best || a < best.a) best = { a, depth: -ratio };
    }
    return best;
  };

  /**
   * Knees hidden: hips and shoulders dropped below standing, as a share of the standing hip height. The SMALLER of
   * the two drops (a squat drops both; a forward bend drops only the shoulders). Ankles seen: hip-to-ankle height
   * instead, which a moving phone does not change. Thigh and shin taken as equal and leaning the same amount:
   * hip height = standing height x sin(knee / 2) / sin(KNEE_STANDING / 2).
   */
  const hips = (r: Reading, b: Baseline) => {
    const H0 = b.hipAnkle ?? SUPPORT.LEGS.HIP_HEIGHT_PER_TORSO * b.T;
    let drop: number | null = null;
    if (r.hipAnkle !== null && b.hipAnkle !== null) drop = b.hipAnkle - r.hipAnkle;
    else if (r.hipY !== null) {
      const hd = r.hipY - b.hipY;
      const sd = r.shY !== null && b.shY !== null ? r.shY - b.shY : null;
      drop = sd === null ? hd : Math.min(hd, sd);
    }
    if (drop === null || H0 <= 0) return null;
    // A short running median: a shaking phone moves the picture back and forth faster than anyone squats.
    hipHistory.push(drop);
    if (hipHistory.length > C.SHAKE_MEDIAN) hipHistory.shift();
    // Dead band: the first DEADBAND of the drop is ignored (a shaking phone, swaying). Near standing a small hip drop
    // means a big knee angle change, so without it shake looks like a shallow squat. Deeper drops are scaled back to
    // full range; the cost is that a very shallow dip with hidden knees reads shallower than it was (never a wrong
    // rejection: it is ignored instead of "not deep enough").
    const raw = pct(hipHistory, 0.5)! / H0;
    const d = Math.max(0, raw - C.DEADBAND) / (1 - C.DEADBAND);
    const share = Math.max(0, Math.min(1, 1 - d));
    const a = 2 * Math.asin(Math.min(1, share * Math.sin((SUPPORT.LEGS.KNEE_STANDING * Math.PI) / 360))) * DEG;
    // Depth is a guess here: the "partial squat" tip only when the hips clearly stayed high (benefit of the doubt).
    return { a, depth: 2 * (SUPPORT.LEGS.KNEE_HEIGHT_SHARE - share) + C.HIDDEN_DEPTH_DOUBT };
  };

  const kneeAngle = ((p: PoseView) => {
    const r = read(p);
    base.push(r);
    const v = viewOf(p);
    const b = base.value;
    const s2 = side2d(p), w = world(p);
    const lg = b ? legs(r, b) : null;
    let pick: { a: number; depth: number | null; src: AngleSource } | null = null;
    const near = (x: number, y: number) => Math.abs(x - y) <= C.CROSS_DEG;
    if (s2 && !Number.isNaN(s2.a)) {
      // Side-on 2D is exact; 3D agrees -> use both, disagrees -> trust the picture.
      pick = w && near(w.a, s2.a) ? { a: (w.a + s2.a) / 2, depth: s2.depth, src: 'blend' } : { a: s2.a, depth: s2.depth, src: '2d' };
    } else if (v === 'front' && lg) {
      // From the front 3D depth (z) is a guess; the thigh height is not. 3D agrees -> use both.
      pick = w && near(w.a, lg.a) ? { a: (w.a + lg.a) / 2, depth: lg.depth, src: 'blend' } : { a: lg.a, depth: lg.depth, src: 'legs' };
    } else if (w && !Number.isNaN(w.a)) pick = { a: w.a, depth: w.depth, src: 'world' };
    else if (lg) pick = { a: lg.a, depth: lg.depth, src: 'legs' };
    if (pick) hipHistory = []; // the hip-drop median restarts when it is next needed
    else if (b) { const h = hips(r, b); if (h) pick = { a: h.a, depth: h.depth, src: 'hips' }; }
    if (!pick) { lastDepth = null; kneeAngle.source = null; return null; }

    // A change of signal mid-set must not look like a movement: the jump is blended out over a few frames.
    if (source !== null && pick.src !== source && lastOut !== null) offset = lastOut - pick.a;
    source = pick.src;
    offset *= C.SWITCH_DECAY;
    if (Math.abs(offset) < 0.5) offset = 0;
    const out = Math.max(0, Math.min(180, pick.a + offset));
    lastOut = out;
    lastDepth = pick.depth;
    kneeAngle.inferred = pick.src === 'hips' || pick.src === 'legs';
    kneeAngle.view = v;
    kneeAngle.source = pick.src;
    return out;
  }) as TrackedMeasure & { view: BodyView | null; source: AngleSource | null; reset: () => void };
  kneeAngle.inferred = false;
  kneeAngle.view = null;
  kneeAngle.source = null;
  /** Start over (person left, phone moved): a new standing baseline is needed. The rep counter calls this. */
  kneeAngle.reset = () => { base.reset(); hipHistory = []; source = null; lastOut = null; offset = 0; view = null; viewRun = 0; };

  /** Hips vs knees per thigh, from the same signal as the knee angle this frame. Call after kneeAngle. */
  const depth: Measure = () => lastDepth;

  /** Heel height above the toes per shin, side-on only (from the front the foot points at the camera). */
  const heelLift: Measure = (p) => {
    if (!sideOn(p)) return null;
    const h = p.side('heel'), t = p.side('foot_index'), k = p.side('knee'), a = p.side('ankle');
    return h && t && k && a ? (t[1] - h[1]) / dist(k, a) : null;
  };

  return {
    kneeAngle,
    depth,
    heelLift,
    get baseline() { return base.value; },
  };
}

/**
 * Posture gate for standing exercises: rep attempts count only while the person stands in view (held about a
 * second, config POSITION.HOLD_MS). Lost (reset) when the body leaves the picture or the person walks around.
 * Inside a rep it says nothing (null): a squat leans and drops, that is not "losing the position".
 *  - false: shoulders or hips not in the picture; walking (hips sliding sideways, or the body growing / shrinking
 *    as it walks toward / away from the phone); at the top, bent over (torso not upright).
 *  - true: at the top, upright, in view, not walking.
 */
export function createStandingCheck(o: { travels?: boolean } = {}) {
  const C = Q();
  let hist: { t: number; x: number; T: number; width: number | null }[] = [];
  return {
    /** `pitchDeg`: the phone's tilt from its motion sensor (degrees up), taken out of the 3D tilt; null = none. */
    push(p: PoseView, t: number, inRep: boolean, pitchDeg: number | null = null): boolean | null {
      const hip = mid(p.get('left_hip'), p.get('right_hip'));
      const sh = mid(p.get('left_shoulder'), p.get('right_shoulder'));
      if (!hip || !sh) { hist = []; return false; }
      const T = dist(hip, sh);
      if (T <= 0) return null;
      const ls = p.get('left_shoulder'), rs = p.get('right_shoulder');
      hist.push({ t, x: hip[0], T, width: ls && rs ? Math.hypot(ls[0] - rs[0], ls[1] - rs[1]) : null });
      while (hist.length > 2 && t - hist[0].t > C.WALK.MS) hist.shift();
      const first = hist[0];
      const secs = (t - first.t) / 1000;
      if (!o.travels && secs >= (C.WALK.MS / 1000) * 0.6) {
        const slide = Math.abs(hip[0] - first.x) / first.T / secs; // torso lengths per second
        const w0 = first.width, w1 = hist[hist.length - 1].width;
        // Shoulder width only means something facing the phone (side-on it is ~0 and noisy).
        const grow = w0 !== null && w1 !== null && w0 > 0.5 * first.T ? Math.abs(w1 / w0 - 1) / secs : 0;
        if (slide > C.WALK.SPEED || grow > C.WALK.GROW) return false;
      }
      if (inRep) return null;
      const tilt = torsoTiltLevel(p, pitchDeg);
      return tilt === null ? null : tilt < SUPPORT.STANDING.UPRIGHT_DEG;
    },
    reset() { hist = []; },
  };
}
