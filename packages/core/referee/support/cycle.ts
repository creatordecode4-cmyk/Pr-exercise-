// Pull-ups and dips, counted as ONE ATTEMPT PER FULL CYCLE (web app, support checks on).
//
// Real phone test (Dec 2026): 4 clean pull-ups gave 13 "not counted" attempts and 1 counted rep; clean dips were
// hardly counted. The old rules drove the rep counter with one raw 2D elbow angle (tests/pullup-dip.test.ts shows
// the same split on synthetic data):
//   - the elbow angle at the dead hang sits right at the "top" threshold, so arm jitter and swinging crossed the
//     attempt-start line again and again;
//   - on the way down the arm straightens unevenly (a re-bend of more than 8°), and the old counter closed the rep
//     there as "not locked out" and opened a new attempt;
//   - from the front, "the side the camera sees best" flips between the left and right arm, two different angles;
//   - the hands and wrists are hidden by the bar or cut off at the top of the picture, so the angle drops out.
//
// Now (thresholds: config.ts SUPPORT.PULLUP / SUPPORT.DIP):
//   - signals measured against the BAR LINE (where the hands hold on, remembered while the wrists are hidden),
//     normalised by the ARM LENGTH learned with straight arms, so phone distance and body size do not matter;
//   - each raw signal: median of a few frames, then an EMA; a new state must hold a few frames;
//   - "progress" 0 = start position (dead hang / dip lockout), 1 = target (chin over the bar / shoulders at elbow
//     level), with separate start and rest thresholds (hysteresis) and a minimum amplitude, so wobbles, swinging
//     and kipping jitter never start an attempt;
//   - a POSITION GATE (hanging from the bar / supported on the bars, about 1 s) so standing under the bar, jumping
//     up and stepping off never make attempts;
//   - one attempt ends only when back at the start position, or when a clear new pull / dip starts after a real
//     return (RETURN_DROP); anything smaller on the way is the same attempt.
// Synthetic data only so far: check with real recordings ("Save landmarks" writes the per-rep cues below).
import { angle, bestChain, dist } from '../geometry.ts';
import type { AngleSource, BodyView, Frame, PoseView, RepEvent, RepExercise, Phase, Vec } from '../types.ts';
import { SUPPORT } from './config.ts';

type Side = 'left' | 'right';
const SIDES: readonly Side[] = ['left', 'right'];

/** Plain-words reasons ("What: how to fix it"). */
export const PULLUP_REASONS = {
  chin: 'Chin over the bar: pull until your chin clears the bar',
  hang: 'Go all the way down: hang with straight arms between reps',
  swing: 'Swinging (counted): keep your body still and pull with your arms',
} as const;
export const DIP_REASONS = {
  shallow: 'Go lower: bend your elbows to about 90°',
  partial: 'Partial dip (counted): lower until your shoulders reach elbow level',
  lockout: 'Lock out: straighten your arms at the top of every dip',
} as const;
/** Start position tips while the gate is closed. */
export const HANG_TIP = 'Hang from the bar with straight arms to start';
export const DIP_SUPPORT_TIP = 'Hold yourself up on the bars with straight arms to start';
/** In position but not yet still with straight arms for READY_MS: no attempt can start. */
export const PULLUP_READY_TIP = 'Get ready: hang still with straight arms';
export const DIP_READY_TIP = 'Get ready: hold still at the top, arms locked';
export const DIP_FRONT_TIP = 'Depth is estimated from the front. For the most exact depth put the phone at your side.';

export type CycleKind = 'pullup' | 'dip';

/** One per counted or judged rep, for the "Save landmarks" file. Logged for tuning, never judged again. */
export type CycleCues = {
  rep: number;
  kind: CycleKind;
  view: BodyView | null;
  /** Highest progress reached (1 = target). */
  peak: number;
  /** Pull-up: lowest nose height under the bar (arm lengths, negative = above). null = nose not seen. */
  noseMin: number | null;
  /** Lowest shoulder height against the bar over the rep, arm lengths (pull-up: under the bar; dip: above the hands). */
  shoulderTop: number | null;
  elbowMin: number | null;
  elbowEnd: number | null;
  /** Sideways hip / ankle travel over the rep, arm lengths. */
  swing: number | null;
  /** Dip, front view: shoulder width at the bottom / at the top (leaning toward the phone makes it bigger). */
  widthGrowth: number | null;
  ms: number;
};

/** One frame turned into what the counter needs. */
export type CycleSignals = {
  /** 0 = start position, 1 = target. null = can't tell this frame (paused, not judged). */
  progress: number | null;
  /** Target reached this frame (chin over the bar / full depth). */
  full: boolean;
  /** Arms near straight. null = can't tell. */
  lockout: boolean | null;
  /** In the start posture (hanging / supported). null = can't tell. */
  inPosition: boolean | null;
  /**
   * The hands moved off the bar line (getting on or off, re-gripping, letting go): the position gate closes at once
   * and must hold again, so the movement of getting on or off is never an attempt.
   */
  handsMoved: boolean;
  view: BodyView | null;
  source: AngleSource | null;
  /** The bar line came from memory (wrists hidden by the bar or cut off). */
  inferred: boolean;
  /** Hip / ankle sideways position (arm lengths) for the swing check. */
  swingX: number | null;
  /** Raw numbers for the debug trace and the per-rep cues. */
  nums: { nose: number | null; shoulder: number | null; elbow: number | null; width: number | null; L: number | null; bar: number | null };
};

/** Median of the last n values, then an EMA. Resets on a gap (null). */
export function smoother(n: number, alpha: number) {
  let buf: number[] = [];
  let ema: number | null = null;
  return {
    push(v: number | null): number | null {
      if (v === null || !Number.isFinite(v)) return ema; // keep the last value through one hidden frame
      buf.push(v);
      if (buf.length > n) buf.shift();
      const m = [...buf].sort((a, b) => a - b)[Math.floor(buf.length / 2)];
      ema = ema === null ? m : ema + alpha * (m - ema);
      return ema;
    },
    reset() { buf = []; ema = null; },
  };
}

/** Value at a share (0..1) of a sorted copy. */
function pct(xs: readonly number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

const meanY = (pts: (Vec | null)[]) => {
  const s = pts.filter((v): v is Vec => v !== null);
  return s.length ? s.reduce((a, v) => a + v[1], 0) / s.length : null;
};
const meanX = (pts: (Vec | null)[]) => {
  const s = pts.filter((v): v is Vec => v !== null);
  return s.length ? s.reduce((a, v) => a + v[0], 0) / s.length : null;
};

/** Arm numbers of one frame: elbow angle and arm length on the best-seen side, shoulder width, mean heights. */
function arms(p: PoseView) {
  const sh = SIDES.map((s) => p.get(`${s}_shoulder`));
  const wr = SIDES.map((s) => p.get(`${s}_wrist`));
  const chain = bestChain(p, ['shoulder', 'elbow', 'wrist']);
  const elbow = chain ? angle(chain.pts[0], chain.pts[1], chain.pts[2]) : null;
  const len = chain ? dist(chain.pts[0], chain.pts[1]) + dist(chain.pts[1], chain.pts[2]) : null;
  const reachSide = bestChain(p, ['shoulder', 'wrist']);
  const reach = reachSide ? dist(reachSide.pts[0], reachSide.pts[1]) : null;
  const width = sh[0] && sh[1] ? Math.abs(sh[0][0] - sh[1][0]) : null;
  return { shY: meanY(sh), wrY: meanY(wr), wrX: meanX(wr), elbow, len, reach, width };
}

/**
 * Are the hands still? On the bar they don't move in the picture (the phone is fixed); getting on or off, re-gripping
 * or letting go moves them. True on a frame where the wrists (median of the last `n` seen frames, so one noisy frame
 * does not count) have drifted more than `limit` from where they last settled; that point then becomes the new anchor,
 * so a slow drift is caught too.
 */
function handMotion(n: number) {
  let ys: number[] = [];
  let anchor: number | null = null;
  let y: number | null = null;
  return {
    /** The wrists' median height over the last few frames (null before any). */
    get y() { return y; },
    push(v: number | null, limit: number | null): boolean {
      if (v === null || limit === null) return false;
      ys.push(v);
      if (ys.length > n) ys.shift();
      const m = [...ys].sort((p, q) => p - q)[Math.floor(ys.length / 2)];
      y = m;
      if (anchor === null) { anchor = m; return false; }
      if (Math.abs(m - anchor) > limit) { anchor = m; return true; }
      return false;
    },
    reset() { ys = []; anchor = null; y = null; },
  };
}

/** Front or side, from shoulder width against arm length (works with the hips hidden), with a few frames' hysteresis. */
function viewTracker() {
  let view: BodyView | null = null, cand: BodyView | null = null, n = 0;
  return (width: number | null, L: number | null): BodyView | null => {
    if (width === null) { if (view === null) view = 'side'; return view; } // far shoulder hidden: side-on
    if (!L) return view;
    const v: BodyView = width / L > SUPPORT.PULLUP.FRONT_WIDTH ? 'front' : 'side';
    if (view === null) { view = v; return view; }
    if (v === view) { n = 0; return view; }
    if (v === cand) n++; else { cand = v; n = 1; }
    if (n >= SUPPORT.SQUAT_COUNT.VIEW_FRAMES) { view = v; n = 0; }
    return view;
  };
}

/** When the signal mix changes (nose appears / disappears), the jump fades out instead of looking like movement. */
function switchFader() {
  let last: string | null = null, prev: number | null = null, bias = 0;
  return (key: string, v: number) => {
    if (last !== null && key !== last && prev !== null) bias = prev - v;
    last = key;
    bias *= SUPPORT.SQUAT_COUNT.SWITCH_DECAY;
    prev = v + bias;
    return prev;
  };
}

export type CycleModel = { kind: CycleKind; push(p: PoseView, t: number): CycleSignals; reset(): void };

/**
 * Pull-ups. Front, back or side view; needs shoulders and the bar line (wrists, seen at least once). The nose is
 * the main signal ("chin over the bar"); from behind, where the nose is not seen, the shoulders' height under the
 * bar stands in. Elbow angle and shoulder-to-wrist reach say whether the arms are straight at the hang.
 */
export function createPullupModel(): CycleModel {
  const C = () => SUPPORT.PULLUP;
  let lens: number[] = [], bars: number[] = [], barXs: number[] = [], noses: number[] = [], shoulders: number[] = [];
  const sNose = smoother(C().MEDIAN, C().EMA), sSh = smoother(C().MEDIAN, C().EMA);
  const motion = handMotion(C().STILL_FRAMES);
  let view = viewTracker();
  let fade = switchFader();
  const keep = (buf: number[], v: number, n: number = C().BASE_FRAMES) => { buf.push(v); if (buf.length > n) buf.shift(); };
  return {
    kind: 'pullup',
    reset() { lens = []; bars = []; barXs = []; noses = []; shoulders = []; sNose.reset(); sSh.reset(); motion.reset(); view = viewTracker(); fade = switchFader(); },
    push(p) {
      const a = arms(p);
      // Arm length: from straight-arm frames (a bent arm in 2D looks shorter only by foreshortening, never longer).
      if (a.len !== null && (a.elbow === null || a.elbow >= C().LOCK_ELBOW)) keep(lens, a.len);
      else if (a.len === null && a.reach !== null) keep(lens, a.reach);
      const L = pct(lens, 0.8);
      // The bar line: where the wrists hold on, while they are above the shoulders (hands on the bar).
      if (a.wrY !== null && a.shY !== null && L && a.wrY < a.shY - C().HANG_WRIST_ABOVE * L) {
        keep(bars, a.wrY, C().BAR_FRAMES);
        if (a.wrX !== null) keep(barXs, a.wrX, C().BAR_FRAMES);
      }
      const barMem = pct(bars, 0.5);
      const moved = L !== null && motion.push(a.wrY, C().BAR_SNAP * L);
      const onBar = a.wrY !== null && barMem !== null && L !== null && Math.abs(motion.y! - barMem) < C().BAR_SNAP * L;
      const bar = onBar ? a.wrY : barMem;
      const inferred = a.wrY === null && bar !== null;
      const nose = p.get('nose');
      const out: CycleSignals = {
        progress: null, full: false, lockout: null, inPosition: null, handsMoved: false, view: view(a.width, L), source: null, inferred, swingX: null,
        nums: { nose: null, shoulder: null, elbow: a.elbow, width: a.width, L, bar },
      };
      if (!L || bar === null || a.shY === null) return out;
      out.handsMoved = moved || (a.wrY !== null && !onBar);
      // Hanging: the hands (now, or the remembered bar when they are hidden) above the shoulders.
      const handY = a.wrY ?? bar;
      out.inPosition = handY < a.shY - C().HANG_WRIST_ABOVE * L;
      const shOff = sSh.push((a.shY - bar) / L);
      const noseOff = sNose.push(nose ? (nose[1] - bar) / L : null);
      const noseNow = nose !== null;
      out.nums.shoulder = shOff; out.nums.nose = noseNow ? noseOff : null;
      // Lockout: elbow straight, or the shoulders a full arm under the bar.
      out.lockout = a.elbow !== null ? a.elbow >= C().LOCK_ELBOW : shOff !== null ? shOff >= C().LOCK_REACH : null;
      // Baselines at the dead hang: the lowest the body hangs (highest offsets) over the last frames.
      if (out.inPosition && shOff !== null) keep(shoulders, shOff, C().BASE_FRAMES * 3);
      if (out.inPosition && noseNow && noseOff !== null) keep(noses, noseOff, C().BASE_FRAMES * 3);
      const s0 = pct(shoulders, 0.9), n0 = pct(noses, 0.9);
      const ps = s0 !== null && shOff !== null && s0 - C().SHOULDER_TOP > C().MIN_SPAN ? (s0 - shOff) / (s0 - C().SHOULDER_TOP) : null;
      const pn = noseNow && n0 !== null && noseOff !== null && n0 - C().NOSE_TOP > C().MIN_SPAN ? (n0 - noseOff) / (n0 - C().NOSE_TOP) : null;
      const raw = pn !== null && ps !== null ? (pn + ps) / 2 : pn ?? ps;
      if (raw === null) return out;
      out.source = pn !== null ? '2d' : 'shoulders';
      out.progress = fade(pn !== null && ps !== null ? 'both' : pn !== null ? 'nose' : 'shoulder', Math.max(-0.5, Math.min(1.5, raw)));
      // Chin over the bar: the nose clears the bar line; seen from behind, the shoulders high enough instead.
      out.full = noseNow && noseOff !== null ? noseOff <= C().NOSE_TOP : shOff !== null && shOff <= C().SHOULDER_TOP;
      // Swinging: the hips (or ankles) sideways from the middle of the hands.
      const hip = meanX([p.get('left_hip'), p.get('right_hip')]) ?? meanX([p.get('left_ankle'), p.get('right_ankle')]);
      const bx = pct(barXs, 0.5);
      out.swingX = hip !== null && bx !== null ? (hip - bx) / L : null;
      return out;
    },
  };
}

/**
 * Dips. Side view is the most exact (elbow angle plus shoulder drop); from the front the shoulders' drop toward the
 * hands is used, corrected for leaning toward the phone (the shoulders look wider). Hips and legs are not needed.
 */
export function createDipModel(): CycleModel {
  const C = () => SUPPORT.DIP;
  let lens: number[] = [], bars: number[] = [], tops: number[] = [], widths: number[] = [];
  const sOff = smoother(C().MEDIAN, C().EMA), sEl = smoother(C().MEDIAN, C().EMA);
  // Shoulder width is noisy frame to frame (two points): smoothed harder, it only corrects the scale.
  const sWidth = smoother(C().MEDIAN * 3, C().EMA / 3);
  const motion = handMotion(C().STILL_FRAMES);
  let view = viewTracker();
  let fade = switchFader();
  const keep = (buf: number[], v: number, n: number = C().BASE_FRAMES) => { buf.push(v); if (buf.length > n) buf.shift(); };
  return {
    kind: 'dip',
    reset() { lens = []; bars = []; tops = []; widths = []; sOff.reset(); sEl.reset(); sWidth.reset(); motion.reset(); view = viewTracker(); fade = switchFader(); },
    push(p) {
      const a = arms(p);
      if (a.len !== null && (a.elbow === null || a.elbow >= C().LOCK_ELBOW)) keep(lens, a.len);
      else if (a.len === null && a.reach !== null) keep(lens, a.reach);
      const L0 = pct(lens, 0.8);
      const v = view(a.width, L0);
      // Front view: leaning toward the phone makes everything look bigger; scale by the shoulder width change.
      const w0 = pct(widths, 0.5);
      const width = a.width === null ? null : sWidth.push(a.width);
      const grow = v === 'front' && width !== null && w0 ? Math.max(0.8, Math.min(1.3, width / w0)) : 1;
      const L = L0 ? L0 * grow : null;
      const out: CycleSignals = {
        progress: null, full: false, lockout: null, inPosition: null, handsMoved: false, view: v, source: null, inferred: false, swingX: null,
        nums: { nose: null, shoulder: null, elbow: a.elbow, width: a.width, L, bar: null },
      };
      if (!L || a.shY === null) return out;
      // The bar line: the hands, while the shoulders are well above them (supported on straight-ish arms).
      if (a.wrY !== null && a.wrY > a.shY + C().SHOULDER_ABOVE * L) keep(bars, a.wrY, C().BAR_FRAMES);
      const barMem = pct(bars, 0.5);
      if (barMem === null) return out;
      // Hands must stay on the bar line: a wrist moving off it (a curl, letting go) is not a dip.
      const moving = motion.push(a.wrY, C().BAR_SNAP * (L0 ?? L));
      const handsOn = !moving && (a.wrY === null || Math.abs(a.wrY - barMem) < C().BAR_SNAP * L);
      out.handsMoved = !handsOn;
      const bar = a.wrY ?? barMem;
      out.inferred = a.wrY === null;
      out.nums.bar = bar;
      const off = sOff.push((bar - a.shY) / L); // shoulders above the hands, arm lengths
      const el = a.elbow === null ? null : sEl.push(a.elbow);
      out.nums.shoulder = off;
      if (off === null) return out;
      out.inPosition = handsOn && off >= C().SHOULDER_ABOVE;
      // Lockout: the elbow straight (side view), else the shoulders a full arm above the hands.
      const side = v === 'side';
      out.lockout = side && el !== null ? el >= C().LOCK_ELBOW : off >= C().LOCK_REACH;
      if (out.inPosition && out.lockout) {
        keep(tops, off, C().BASE_FRAMES * 3);
        if (a.width !== null) keep(widths, a.width);
      }
      const top = pct(tops, 0.9);
      if (top === null || !handsOn) return out;
      const pd = (top - off) / C().FULL_DROP;
      // From the front the elbow is not seen bending and the reach check flickers: locked = the shoulders are back
      // up at the learned top height (within READY_ZONE of the full drop).
      if (!side) out.lockout = pd <= C().READY_ZONE;
      const pe = side && el !== null ? (C().TOP_ELBOW - el) / (C().TOP_ELBOW - C().FULL_ELBOW) : null;
      const raw = pe !== null ? (pd + pe) / 2 : pd;
      out.source = pe !== null ? 'blend' : 'shoulders';
      out.progress = fade(pe !== null ? 'both' : 'drop', Math.max(-0.5, Math.min(1.5, raw)));
      out.full = (pe !== null && el! <= C().FULL_ELBOW) || pd >= 1;
      return out;
    },
  };
}

type Cfg = {
  START: number; REST: number; RETURN_DROP: number; HOLD_FRAMES: number; MIN_ATTEMPT_MS: number; TRACE_FRAMES: number; FULL_FRAMES: number;
  READY_MS: number; READY_ZONE: number; STEADY: number; STEADY_SWING: number; LOCK_PROGRESS: number; FAIL_MIN: number; MERGE_MS: number;
  hold: number; lost: number;
};
const cfgOf = (kind: CycleKind): Cfg => {
  const c = kind === 'pullup' ? SUPPORT.PULLUP : SUPPORT.DIP;
  return {
    START: c.START, REST: c.REST, RETURN_DROP: c.RETURN_DROP, HOLD_FRAMES: c.HOLD_FRAMES, MIN_ATTEMPT_MS: c.MIN_ATTEMPT_MS, TRACE_FRAMES: c.TRACE_FRAMES, FULL_FRAMES: c.FULL_FRAMES,
    READY_MS: c.READY_MS, READY_ZONE: c.READY_ZONE, STEADY: c.STEADY, STEADY_SWING: c.STEADY_SWING, LOCK_PROGRESS: c.LOCK_PROGRESS, FAIL_MIN: c.FAIL_MIN, MERGE_MS: c.MERGE_MS,
    hold: kind === 'pullup' ? SUPPORT.PULLUP.HANG_HOLD_MS : SUPPORT.DIP.SUPPORT_HOLD_MS,
    lost: kind === 'pullup' ? SUPPORT.PULLUP.HANG_LOST_MS : SUPPORT.DIP.SUPPORT_LOST_MS,
  };
};

/** One line of the debug trace (?debug=1, and the landmarks file): the signals and the state, per frame. */
/**
 * The counter's state in one frame, for tuning from landmark files: NOT_READY (not yet still in the start position),
 * READY (in the start position), MOVING (an attempt runs), then on the frame an attempt ends: COUNTED, NOT_COUNTED
 * (a real attempt the user is told about) or SILENT (too small, a spike, merged with the last fail, or dropped).
 */
export type CycleState = 'NOT_READY' | 'READY' | 'MOVING' | 'COUNTED' | 'NOT_COUNTED' | 'SILENT';

export type TraceRow = {
  t: number; state: CycleState; phase: Phase; gate: boolean; progress: number | null; full: boolean; lockout: boolean | null;
  nose: number | null; shoulder: number | null; elbow: number | null; L: number | null; bar: number | null;
  view: BodyView | null; event: string | null;
};

const r3 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
const r1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

/**
 * The counter for pull-ups and dips. Same outside as the rep counter (engine.ts createRepCounter delegates here),
 * plus the position gate, a per-frame trace and per-rep cues.
 *
 *   waiting (NOT_READY) --(gate open, progress <= REST, arms straight, still for READY_MS)--> up (READY)
 *   up --(progress >= START, HOLD frames)--> goingDown (MOVING)     an attempt begins (minimum amplitude)
 *   goingDown --(target reached)--> bottom; --(fell back RETURN_DROP from the peak)--> goingUp
 *   goingUp --(progress <= REST, HOLD frames, arms straight)--> up   attempt judged once
 *   goingUp --(after a real return, progress rises again by START-REST, HOLD frames)--> the attempt is judged
 *            ("go all the way down" / "lock out") and the next one begins
 * Gate closed (dropped off the bar, standing, letting go) = the attempt in progress is dropped, never judged.
 *
 * Silence (real phone test: small movements made ~10 "not counted" entries): an attempt that never reached the target
 * is reported only when it went at least FAIL_MIN of the way; a fail within MERGE_MS of the last one is merged into
 * it. Everything else ends SILENT: no event, no sound, no rep number.
 */
export function createCycleCounter(ex: RepExercise, model: CycleModel, rules: { MIN_REP_MS: number; TOO_FAST: string }, viewOf: (f: Frame) => PoseView) {
  const kind = model.kind;
  const K = cfgOf(kind);
  const { top, bottom } = ex.primary;
  let phase: Phase = 'waiting';
  let repNo = 0, skipped = 0;
  let angleNow: number | null = null;
  let sig: CycleSignals | null = null;
  let gate = false, since: number | null = null, lostSince: number | null = null;
  // attempt state
  let peak = -Infinity, valley = Infinity, fullFrames = 0, attemptT = 0, lastEndT: number | null = null;
  let riseRun = 0, startRun = 0, lockedRun = 0;
  // READY: since when the start position has been held, and the progress range over that time (steadiness).
  let readySince: number | null = null, readyMin = Infinity, readyMax = -Infinity, readyAvg = 0, swingLo = 0, swingHi = 0;
  let lastFailT: number | null = null, bentRun = 0;
  /** Why the attempt that just ended was silent (for the trace). */
  let silentWhy: string | null = null;
  let swingMin = Infinity, swingMax = -Infinity, noseMin = Infinity, shTop = Infinity, elbowMin = Infinity;
  let widthTop: number | null = null, widthBottom: number | null = null;
  let trace: TraceRow[] = [];
  const cues: CycleCues[] = [];

  const toAngle = (x: number) => top - Math.max(-0.3, Math.min(1.3, x)) * (top - bottom);

  const beginAttempt = (x: number, t: number) => {
    phase = 'goingDown'; peak = x; valley = Infinity; fullFrames = 0; attemptT = t;
    riseRun = lockedRun = 0;
    swingMin = Infinity; swingMax = -Infinity; noseMin = Infinity; shTop = Infinity; elbowMin = Infinity;
    widthTop = sig?.nums.width ?? null; widthBottom = null;
  };
  const dropAttempt = () => { phase = 'waiting'; peak = -Infinity; valley = Infinity; riseRun = startRun = lockedRun = 0; };

  /** Judge the attempt that just ended. `locked` = the arms got straight at its end. null = silent (see silentWhy). */
  const judgeAttempt = (t: number, locked: boolean): RepEvent | null => {
    const full = fullFrames >= K.FULL_FRAMES;
    silentWhy = null;
    // A short dip in the signal that never reached the target is a spike. A real rep that reached it is always
    // judged, however quick: then the too-fast rule below says so instead of the rep vanishing.
    if (!full && t - attemptT < K.MIN_ATTEMPT_MS) { silentWhy = 'too short'; return null; }
    // Not a deliberate attempt: it never got FAIL_MIN of the way to the target.
    if (!full && peak < K.FAIL_MIN) { silentWhy = `too small (${Math.round(peak * 100)}%)`; return null; }
    let valid: boolean, reason: string | null, score: number;
    const swing = Number.isFinite(swingMax) ? swingMax - swingMin : null;
    if (kind === 'pullup') {
      if (!full) [valid, reason, score] = [false, PULLUP_REASONS.chin, 0];
      else if (!locked) [valid, reason, score] = [false, PULLUP_REASONS.hang, 0];
      else if (swing !== null && swing > SUPPORT.PULLUP.SWING) [valid, reason, score] = [true, PULLUP_REASONS.swing, SUPPORT.PULLUP.SWING_SCORE];
      else [valid, reason, score] = [true, null, 1];
    } else {
      const deep = full || peak >= 1;
      if (!deep && peak < SUPPORT.DIP.MIN_DEPTH) [valid, reason, score] = [false, DIP_REASONS.shallow, 0];
      else if (!locked) [valid, reason, score] = [false, DIP_REASONS.lockout, 0];
      else if (!deep) [valid, reason, score] = [true, DIP_REASONS.partial, Math.round((0.6 + 0.4 * peak) * 100) / 100];
      else [valid, reason, score] = [true, null, 1];
    }
    // One "not counted" per real movement: a fail right after the last fail is the same struggle, merged into it.
    if (!valid) {
      const merged = lastFailT !== null && t - lastFailT < K.MERGE_MS;
      lastFailT = t;
      if (merged) { silentWhy = 'merged with the last fail'; return null; }
    }
    // Same rule as the server: at least MIN_REP_MS since the previous rep ended.
    const fast = lastEndT !== null && t - lastEndT < rules.MIN_REP_MS;
    lastEndT = t;
    if (fast && valid) [valid, reason] = [false, rules.TOO_FAST];
    repNo++;
    const ang: Record<string, number> = { progress_peak: Math.round(peak * 100) / 100 };
    if (Number.isFinite(elbowMin)) ang.elbow_min = Math.round(elbowMin);
    if (swing !== null) ang.swing = Math.round(swing * 100) / 100;
    cues.push({
      rep: repNo, kind, view: sig?.view ?? null, peak: Math.round(peak * 1000) / 1000,
      noseMin: Number.isFinite(noseMin) ? r3(noseMin) : null,
      shoulderTop: Number.isFinite(shTop) ? r3(shTop) : null,
      elbowMin: Number.isFinite(elbowMin) ? r1(elbowMin) : null,
      elbowEnd: r1(sig?.nums.elbow),
      swing: r3(swing), widthGrowth: widthTop && widthBottom ? r3(widthBottom / widthTop - 1) : null,
      ms: Math.round(t - attemptT),
    });
    return { rep_no: repNo, valid, reason, form_score: score, angles: ang };
  };

  return {
    get phase() { return phase; },
    get count() { return repNo; },
    get skipped() { return skipped; },
    /** The progress shown as the exercise's primary angle (top = start position, bottom = target), for the bar. */
    get angle() { return angleNow; },
    get inferred() { return sig?.inferred ?? false; },
    get view(): BodyView | null { return sig?.view ?? null; },
    get source(): AngleSource | null { return sig?.source ?? null; },
    /** In the start position, still, for READY_MS: attempts can start. */
    get ready() { return gate && phase !== 'waiting'; },
    /** What to do now, before attempts can start (null once ready). */
    get tip(): string | null {
      if (!gate) return kind === 'pullup' ? HANG_TIP : DIP_SUPPORT_TIP;
      if (phase === 'waiting') return kind === 'pullup' ? PULLUP_READY_TIP : DIP_READY_TIP;
      return null;
    },
    /** The position gate (hanging / supported, held about a second). */
    get gate(): boolean | null { return sig?.inPosition === null && !gate ? null : gate; },
    get trace(): TraceRow[] { return trace.map((r) => ({ ...r })); },
    get cues(): CycleCues[] { return cues.map((c) => ({ ...c })); },
    /** Live numbers for the debug view. */
    get debug(): Record<string, number | string | boolean | null> {
      const n = sig?.nums;
      return {
        state: trace.at(-1)?.state ?? 'NOT_READY', gate, progress: r3(sig?.progress), full: sig?.full ?? null, lockout: sig?.lockout ?? null,
        nose_bar: r3(n?.nose), shoulder_bar: r3(n?.shoulder), elbow_deg: r1(n?.elbow), arm_L: r3(n?.L), bar_y: r3(n?.bar),
        peak: Number.isFinite(peak) ? r3(peak) : null,
      };
    },
    measureOf(_id: string) { return null; },
    reset() { dropAttempt(); gate = false; since = null; lostSince = null; lastFailT = null; model.reset(); },

    push(frame: Frame): RepEvent | null {
      const t = frame.t;
      sig = model.push(viewOf(frame), t);
      if (sig.handsMoved) { gate = false; since = null; lostSince = null; }
      // Position gate: in position HOLD ms to open, out of it LOST ms to close. Unknown frames change nothing.
      if (sig.inPosition === true) {
        lostSince = null;
        if (!gate) { since ??= t; if (t - since >= K.hold) gate = true; }
      } else if (sig.inPosition === false) {
        since = null;
        if (gate) { lostSince ??= t; if (t - lostSince >= K.lost) { gate = false; lostSince = null; } }
      }
      const x = sig.progress;
      // READY: the start position held still for READY_MS: in position, hands still, arms straight, the progress
      // (slowly averaged, so tracking noise does not reset it) within READY_ZONE and moving less than STEADY, the hips
      // swinging less than STEADY_SWING. Any frame past START (a real pull or dip) starts the wait again. Timed from
      // the first such frame in position, so it runs alongside the position gate.
      let readyHeld = false;
      // Arms straight: a few bent frames are tracking noise; HOLD_FRAMES bent in a row is a bent arm.
      bentRun = sig.lockout === false || (sig.lockout === null && (x === null || x > K.LOCK_PROGRESS)) ? bentRun + 1 : 0;
      if (sig.inPosition === true && !sig.handsMoved && x !== null && x < K.START && bentRun < K.HOLD_FRAMES) {
        const sw = sig.swingX ?? 0;
        readyAvg = readySince === null ? x : readyAvg + 0.15 * (x - readyAvg);
        if (readySince === null) { readySince = t; readyMin = readyMax = readyAvg; swingLo = swingHi = sw; }
        readyMin = Math.min(readyMin, readyAvg); readyMax = Math.max(readyMax, readyAvg);
        swingLo = Math.min(swingLo, sw); swingHi = Math.max(swingHi, sw);
        if (readyAvg > K.READY_ZONE || readyMax - readyMin > K.STEADY || swingHi - swingLo > K.STEADY_SWING) {
          readySince = t; readyMin = readyMax = readyAvg; swingLo = swingHi = sw;
        }
        readyHeld = t - readySince >= K.READY_MS;
      } else readySince = null;
      let event: string | null = null;
      let rep: RepEvent | null = null;
      if (!gate) {
        if (phase !== 'waiting') { event = 'gate lost: attempt dropped'; dropAttempt(); }
      } else if (x === null) {
        skipped++;
      } else {
        angleNow = toAngle(x);
        const hold = K.HOLD_FRAMES;
        if (phase !== 'waiting' && phase !== 'up') {
          if (sig.full) fullFrames++;
          if (sig.swingX !== null) { swingMin = Math.min(swingMin, sig.swingX); swingMax = Math.max(swingMax, sig.swingX); }
          if (sig.nums.nose !== null && kind === 'pullup') noseMin = Math.min(noseMin, sig.nums.nose);
          // Pull-up: lowest shoulder height under the bar (highest body); dip: lowest shoulder height above the hands.
          if (sig.nums.shoulder !== null) shTop = Math.min(shTop, sig.nums.shoulder);
          if (sig.nums.elbow !== null) elbowMin = Math.min(elbowMin, sig.nums.elbow);
          if (x >= peak - 0.05 && sig.nums.width !== null) widthBottom = sig.nums.width;
        }
        switch (phase) {
          case 'waiting':
            if (readyHeld) { phase = 'up'; event = 'ready'; }
            break;
          case 'up':
            startRun = x >= K.START ? startRun + 1 : 0;
            if (startRun >= hold) { beginAttempt(x, t); event = 'attempt starts'; startRun = 0; }
            break;
          case 'goingDown':
          case 'bottom':
            peak = Math.max(peak, x);
            if (sig.full && phase === 'goingDown') { phase = 'bottom'; event = 'target reached'; }
            if (x <= peak - K.RETURN_DROP / 2) { phase = 'goingUp'; valley = x; event = 'returning'; }
            break;
          case 'goingUp': {
            valley = Math.min(valley, x);
            // A clear rise again before reaching the start position: the next attempt has begun.
            if (peak - valley >= K.RETURN_DROP && x >= valley + (K.START - K.REST)) riseRun++; else riseRun = 0;
            // Back up above the peak without a real return: still the same attempt (a wobble).
            if (peak - valley < K.RETURN_DROP && x > peak) { phase = sig.full || fullFrames >= K.FULL_FRAMES ? 'bottom' : 'goingDown'; peak = x; riseRun = 0; break; }
            // Back at the start position: progress back down (arms straight, or the body fully back down).
            lockedRun = x <= K.REST && (sig.lockout !== false || x <= K.LOCK_PROGRESS) ? lockedRun + 1 : 0;
            if (lockedRun >= hold) {
              rep = judgeAttempt(t, true);
              event = rep ? `judged: ${rep.valid ? 'counted' : 'not counted'}` : `silent: ${silentWhy}`;
              phase = 'up'; peak = -Infinity; lockedRun = 0;
            } else if (riseRun >= hold) {
              rep = judgeAttempt(t, false);
              event = rep ? `judged (no full return): ${rep.valid ? 'counted' : 'not counted'}` : `silent: ${silentWhy}`;
              beginAttempt(x, t);
            }
            break;
          }
        }
      }
      const state: CycleState = rep ? (rep.valid ? 'COUNTED' : 'NOT_COUNTED')
        : event?.startsWith('silent') || event?.startsWith('gate lost') ? 'SILENT'
        : phase === 'waiting' ? 'NOT_READY' : phase === 'up' ? 'READY' : 'MOVING';
      trace.push({
        t: Math.round(t), state, phase, gate, progress: r3(x), full: sig.full, lockout: sig.lockout,
        nose: r3(sig.nums.nose), shoulder: r3(sig.nums.shoulder), elbow: r1(sig.nums.elbow), L: r3(sig.nums.L), bar: r3(sig.nums.bar),
        view: sig.view, event,
      });
      if (trace.length > K.TRACE_FRAMES) trace.shift();
      return rep;
    },
  };
}

export type CycleCounter = ReturnType<typeof createCycleCounter>;
