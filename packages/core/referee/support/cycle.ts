// Pull-ups and dips, counted as ONE ATTEMPT PER FULL CYCLE (web app, support checks on), from ANY camera angle.
//
// History (real phone tests, Dec 2026):
//   - PR #27: one pull-up became 3-4 "not counted" attempts (a raw 2D elbow angle jittering at its threshold).
//   - PR #28: small movements were silenced (READY hold, FAIL_MIN, merge), but READY needed visible wrists and
//     straight arms.
//   - Then: phone on the floor ~1 m away looking UP, bar and hands cut off at the top of the picture. The screen said
//     "Hang from the bar with straight arms to start" for 20 s and counted 0 clean pull-ups: with the wrists out of
//     the picture the old model had no bar line, so the gate never opened (tests/pullup-any-angle.test.ts repro).
//
// Now (thresholds: config.ts SUPPORT.PULLUP / SUPPORT.DIP; nothing needs the wrists):
//   - START POSITION and BASELINE: shoulders and elbows seen, in the start posture (pull-up: the elbows point the same
//     way as the head, arms up; dip: away from it, arms down; works whatever the phone's tilt or roll), still for
//     CAL_MS. The baseline is the median of those frames: shoulder midpoint, elbow direction, nose.
//   - UP AXIS: from that posture (elbows + head direction), then the principal axis of the shoulders' own movement
//     once there is enough of it (updated only between attempts). Image-vertical is never assumed.
//   - UNIT: shoulder widths, measured as the upper arm's on-screen length ALONG that axis at the start, divided by
//     the upper-arm / shoulder-width ratio (the person's own from 3D world landmarks when the frame has them). A phone
//     looking up shortens both the arm and the movement by the same factor, so the ratio stays right. (2D shoulder
//     width does not shrink when the phone tilts, and is near 0 side-on, so it is only a fallback.) World landmarks are
//     hip-centred: the whole body rising is not in them, so they are used for ratios and angles only.
//   - SIGNALS: (a) shoulder displacement along the axis, in SW, against TOP; (b) the elbows coming down to shoulder
//     level (pull-up) / the shoulders down to the elbows (dip), against the start: needs elbows, not wrists;
//     (c) wrists seen: 3D reach (pull-up) or elbow angle (dip) joins (b). Progress = the smaller of (a) and (b), so
//     a jump onto the bar (shoulders up, arms straight) or walking with the arms down never looks like a rep. Elbows
//     out of the picture mid-rep: the nose stands in for (b), else (a) alone.
//   - Straight arms (lockout) only when the wrists are seen, and only for the "Go all the way down" tip.
//   - Hysteresis, smoothing, READY, silence below FAIL_MIN and merging: as in #28 (createCycleCounter).
// Synthetic data only so far: check with real recordings ("Save landmarks" writes the trace and per-rep cues).
import { angle, dist, oneEuro } from '../geometry.ts';
import type { AngleSource, BodyView, Decision, Frame, Joint, PoseView, RepEvent, RepExercise, Phase, Vec } from '../types.ts';
import { SUPPORT } from './config.ts';
import { createBodyScale, createDrift, createRest, createVisFilter } from './track.ts';
import { plausibleHips } from './visible.ts';
import { createChirality } from './chirality.ts';

/** Plain-words reasons ("What: how to fix it"). */
export const PULLUP_REASONS = {
  chin: 'Chin over the bar: pull until your chin clears the bar',
  hang: 'Go all the way down: hang with straight arms between reps',
  swing: 'Swinging (counted): keep your body still and pull with your arms',
  /** Range-based (bar not in view): moved, but less than the person's own usual range. */
  partial: 'Partial pull: pull higher, like your other reps',
} as const;
/** Small label while pull-ups are counted from the range of movement (bar and hands out of the picture). */
export const RANGE_LABEL = 'Counted by your range (bar not in view)';
/**
 * Seen from behind (phone behind the user, often low) the chin and the bar cannot be judged even when the hands are in
 * the picture: always counted by the person's own range, and the screen says so. Never claims chin over the bar.
 */
export const RANGE_BACK_LABEL = 'Counted by your range (back view, bar position estimated)';
export const DIP_REASONS = {
  shallow: 'Go lower: bend your elbows to about 90°',
  partial: 'Partial dip (counted): lower until your shoulders reach elbow level',
  lockout: 'Lock out: straighten your arms at the top of every dip',
} as const;
/** Start position tips while the gate is closed. */
export const HANG_TIP = 'Hang from the bar to start';
export const DIP_SUPPORT_TIP = 'Hold yourself up on the bars to start';
/** In position, the baseline not set yet or not still: no attempt can start. */
export const PULLUP_READY_TIP = 'Get ready: hang still for a moment';
export const DIP_READY_TIP = 'Get ready: hold still at the top for a moment';
/** Shoulders or elbows not in the picture: the one placement message. */
export const PLACE_TIP = 'Move the phone back or up so your shoulders and elbows are in view';
export const DIP_FRONT_TIP = 'Depth is estimated from the front. For the most exact depth put the phone at your side.';

/**
 * Why counting has not started (the gate is not armed), one at a time, most important first (the tip shown is the most
 * frequent over TRACK.REASON_MS, so it does not flicker):
 *   light  - the lighting check says backlit or too dark (web, support/light.ts)
 *   parts  - shoulders / elbows not seen well enough to tell the posture
 *   place  - the body is too small or too big in the picture
 *   moving - the body drifts (someone walking about) or the hands / picture moved
 *   arms   - seen, still, but not in the start posture (arms not up on the bar / not supported on the bars)
 *   steady - all fine: hold still a moment (ARM_MS)
 */
export type GateReason = 'light' | 'parts' | 'place' | 'moving' | 'arms' | 'steady';
export const GATE_TIPS = {
  light: 'Too dark or backlit: move away from the window or turn a light on',
  parts: 'I can\u2019t see your shoulders and elbows well',
  place: PLACE_TIP,
  moving: 'Person is moving around',
  armsPullup: 'Arms need to be up on the bar',
  armsDip: 'Arms need to be straight down on the bars',
  steady: 'Hold still for a moment',
} as const;
/** The manual arm button. */
export const MANUAL_ARM_LABEL = 'I\u2019m hanging, start counting';
/** Lighting the counter is told about (web lighting check). */
export type LightFlags = { backlit: boolean; dark: boolean };

export type CycleKind = 'pullup' | 'dip';

/** One per counted or judged rep, for the "Save landmarks" file. Logged for tuning, never judged again. */
export type CycleCues = {
  rep: number;
  kind: CycleKind;
  view: BodyView | null;
  /** Highest progress reached (1 = target). */
  peak: number;
  /** Largest shoulder displacement along the axis, shoulder widths (pull-up: up; dip: down). */
  dispMax: number | null;
  /** Largest arm progress (elbows to shoulder level), 1 = target. */
  armMax: number | null;
  elbowMin: number | null;
  elbowEnd: number | null;
  /** Sideways travel over the rep (hips, else shoulders), shoulder widths. */
  swing: number | null;
  /** Up axis used, degrees (0 = picture up, clockwise), and the unit (picture heights per shoulder width). */
  axis: number | null;
  unit: number | null;
  ms: number;
  /** Counted from the range of movement (wrists out of the picture), the rest level, R_ref and the torso scale L. */
  rangeBased?: boolean;
  rest?: number | null;
  rref?: number | null;
  L?: number | null;
  /** Camera pitch (degrees up from level) and the signals that set the progress (see signalsText). */
  pitch?: number | null;
  signals?: string | null;
};

/** One frame turned into what the counter needs. */
export type CycleSignals = {
  /** 0 = start position, 1 = target. null = can't tell this frame (no baseline yet, parts hidden). */
  progress: number | null;
  /** Target reached this frame. */
  full: boolean;
  /** Arms near straight. null = can't tell (wrists not seen): never held against the user. */
  lockout: boolean | null;
  /** In the start posture (before a baseline) / not off the bar (after). null = can't tell. */
  inPosition: boolean | null;
  /**
   * The start position broke abruptly: the hands moved (getting on or off, re-gripping) or the picture jumped (the
   * phone was moved). The gate closes at once and the baseline is set again, so it is never an attempt.
   */
  handsMoved: boolean;
  view: BodyView | null;
  source: AngleSource | null;
  /** Wrists not seen (cut off or hidden by the bar): judged without them. */
  inferred: boolean;
  /** Sideways position for the swing check, shoulder widths. */
  swingX: number | null;
  /** Shoulders and elbows (or, once started, the nose) seen: enough to count. false = say where to put the phone. */
  partsSeen: boolean;
  /** Raw numbers for the debug view, the trace and the per-rep cues. */
  nums: {
    /** Shoulder displacement along the axis, SW (pull-up: up; dip: down). */
    disp: number | null;
    /** Its target, SW (config TOP). */
    top: number;
    /** Arm progress (1 = elbows at shoulder level / shoulders at elbow level). */
    arm: number | null;
    /** Nose displacement along the axis, SW. */
    nose: number | null;
    /** Head displacement along the axis, SW: the nose, else the ear midpoint (back view). Signal (b). */
    head?: number | null;
    /** Shoulder width against the start, -1..: signal (d), logged only (weight 0). */
    widthChange?: number | null;
    /** Camera pitch estimated from the hanging upper arm (3D), degrees up from level. Pull-ups only. */
    pitch?: number | null;
    /** Which signals set the progress this frame (debug): 'arm' = shoulders + elbows, 'nose' = shoulders + head, 'shoulders'. */
    used?: 'arm' | 'nose' | 'shoulders' | null;
    elbow: number | null;
    /** Picture heights per shoulder width. */
    unit: number | null;
    /** Up axis, degrees from picture-up, clockwise. */
    axis: number | null;
    /** Baseline shoulder midpoint in the picture (x, y). */
    base: [number, number] | null;
    /** 2D shoulder width / unit (about 1 facing the phone, about 0 side-on). */
    width: number | null;
    /** The start-posture check this frame (pull-up: elbows up above the shoulders; dip: down). null = can't tell. */
    posture?: boolean | null;
  };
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

type V2 = [number, number];
const v2 = (p: Vec): V2 => [p[0], p[1]];
const sub2 = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const dot2 = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];
const len2 = (a: V2) => Math.hypot(a[0], a[1]);
const unit2 = (a: V2): V2 | null => { const l = len2(a); return l > 1e-9 ? [a[0] / l, a[1] / l] : null; };
const dot3 = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit3 = (a: Vec): Vec | null => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
const mean2 = (xs: V2[]): V2 => [xs.reduce((s, v) => s + v[0], 0) / xs.length, xs.reduce((s, v) => s + v[1], 0) / xs.length];
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const median2 = (xs: V2[]): V2 => [median(xs.map((v) => v[0])), median(xs.map((v) => v[1]))];
/** Degrees from picture-up (0, -1), clockwise. */
const deg2 = (a: V2) => (Math.atan2(a[0], -a[1]) * 180) / Math.PI;

/** Principal axis of 2D points: direction and the spread (standard deviation) along it and across it. */
export function principalAxis(pts: readonly V2[]): { axis: V2; major: number; minor: number } | null {
  if (pts.length < 2) return null;
  const m = mean2([...pts]);
  let a = 0, b = 0, c = 0;
  for (const p of pts) { const x = p[0] - m[0], y = p[1] - m[1]; a += x * x; b += x * y; c += y * y; }
  a /= pts.length; b /= pts.length; c /= pts.length;
  const tr = (a + c) / 2, d = Math.sqrt(((a - c) / 2) ** 2 + b * b);
  const l1 = tr + d, l2 = Math.max(0, tr - d);
  const v = unit2(Math.abs(b) > 1e-12 ? [b, l1 - a] : a >= c ? [1, 0] : [0, 1]);
  return v ? { axis: v, major: Math.sqrt(l1), minor: Math.sqrt(l2) } : null;
}

/**
 * Are the hands still? On the bar they don't move in the picture; getting on or off, re-gripping or letting go moves
 * them. True on a frame where the wrists (median of the last `n` seen frames) drifted more than `limit` from where
 * they last settled (re-set whenever they are held still); that point then becomes the new anchor. Wrists not seen =
 * no information.
 */
function handMotion(n: number) {
  let pts: V2[] = [];
  let anchor: V2 | null = null;
  return {
    /** `wide`: a flickering (backlit) picture: the median over 3n frames, so thrown points do not move it. */
    push(v: V2 | null, limit: number | null, wide = false): boolean {
      if (v === null || limit === null) return false;
      pts.push(v);
      while (pts.length > (wide ? 3 * n : n)) pts.shift();
      const m = median2(pts);
      if (anchor === null) { anchor = m; return false; }
      if (len2(sub2(m, anchor)) > limit) { anchor = m; return true; }
      // Settled (the last frames all close together): that is where the hands are now. Without this the anchor could
      // stay where they were part-way through getting on, and jitter later tips it over the limit.
      if (pts.length >= n && pts.every((p) => len2(sub2(p, m)) <= 0.3 * limit)) anchor = m;
      return false;
    },
    reset() { pts = []; anchor = null; },
  };
}

/**
 * Front, back or side, from 2D shoulder width against the unit (wide = front or back) and whether the face is seen
 * (nose or an eye: no face with both shoulders wide = the back), with a few frames' hysteresis. Only a label: the
 * counting signal (shoulder travel along the body's up axis) is the same for every view.
 */
function viewTracker(frontWidth: number) {
  let view: BodyView | null = null, cand: BodyView | null = null, n = 0;
  return (width: number | null, face = true): BodyView | null => {
    if (width === null) { if (view === null) view = 'side'; return view; } // far shoulder hidden: side-on
    const v: BodyView = width > frontWidth ? (face ? 'front' : 'back') : 'side';
    if (view === null) { view = v; return view; }
    if (v === view) { n = 0; return view; }
    if (v === cand) n++; else { cand = v; n = 1; }
    if (n >= SUPPORT.SQUAT_COUNT.VIEW_FRAMES) { view = v; n = 0; }
    return view;
  };
}

/** When the signal mix changes (elbows leave the picture, wrists appear), the jump fades out instead of looking like movement. */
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

/**
 * Turns frames into signals. `idle` (from the counter): no attempt is running, so the baseline and the axis may be
 * updated.
 */
/** `assume`: the user said they are in the start posture (manual arm). `relaxed`: backlit / low visibility. */
export type CycleModel = { kind: CycleKind; push(p: PoseView, t: number, idle?: boolean, assume?: boolean, relaxed?: boolean): CycleSignals; reset(): void };

/** pair: both elbows seen (their mean is symmetric, so it points along the body's up). */
type Sample = { t: number; S: V2; e: V2; n: V2 | null; q: V2 | null; w: number | null; h: V2 | null; ratio: number | null; e3: Vec | null; pair: boolean; p: number | null; d: number | null };
/** e3: the 3D shoulder-to-elbow direction at the start (world landmarks), when every sample had it. */
/** q: the ear midpoint from the shoulders (the head seen from behind); w: the 2D shoulder width at the start. */
type Baseline = { S: V2; e: V2; n: V2 | null; q: V2 | null; w: number | null; h: V2 | null; up: V2; unit: number; e3: Vec | null };

/**
 * Pull-ups and dips from any camera angle (see the header). Needs the shoulders and the elbows to set the baseline;
 * after that the shoulders alone keep counting (the elbows often leave the picture at the top of a wide-grip pull-up).
 */
export function createMotionModel(kind: CycleKind): CycleModel {
  const C = () => (kind === 'pullup' ? SUPPORT.PULLUP : SUPPORT.DIP);
  // Progress direction along "up": a pull-up rises, a dip goes down.
  const dir = kind === 'pullup' ? 1 : -1;
  let win: Sample[] = [];
  let base: Baseline | null = null;
  let axis: V2 | null = null;
  let hist: V2[] = [];
  let meds: V2[] = [];
  // Recent shoulder medians (for the jolt check) and the last body scale, kept when the baseline is forgotten.
  let medHist: { S: V2; t: number }[] = [];
  let lastUnit: number | null = null;
  // The progress of the previous frame (null when there was none): kept with each calibration sample.
  let lastProg: number | null = null, lastDisp: number | null = null;
  let poseMiss = 0;
  const sDisp = smoother(C().MEDIAN, C().EMA), sArm = smoother(C().MEDIAN, C().EMA), sNose = smoother(C().MEDIAN, C().EMA);
  // Each hand on its own: one wrist dropping in and out of view must not look like the hands moving.
  const hands = [handMotion(C().STILL_FRAMES), handMotion(C().STILL_FRAMES)];
  let view = viewTracker(C().FRONT_WIDTH);
  let fade = switchFader();
  const forget = () => {
    win = []; base = null; axis = null; hist = []; meds = []; medHist = [];
    sDisp.reset(); sArm.reset(); sNose.reset(); fade = switchFader();
  };

  /** Start posture: arms up (pull-up) / down (dip) relative to the head, the hips, or (neither seen) the picture. */
  const posture = (e: V2, n: V2 | null, h: V2 | null): boolean | null => {
    const eu = unit2(e);
    const ref = (n && unit2(n)) ?? (h && unit2([-h[0], -h[1]])) ?? [0, -1] as V2;
    if (!eu) return null;
    const cos = dot2(eu, ref);
    return kind === 'pullup' ? cos > C().POSTURE_COS : cos < -C().POSTURE_COS;
  };

  /**
   * Up direction of the start posture: the elbows (pull-up: up; dip: down). Both elbows seen: their mean alone (the head
   * sits forward of the shoulders in a side view and would tilt it). One elbow: the head (else the hips) evens out
   * how far that arm leans sideways.
   */
  const upOf = (e: V2, n: V2 | null, h: V2 | null, pair: boolean): V2 => {
    const eu = unit2(kind === 'pullup' ? e : [-e[0], -e[1]])!;
    if (pair) return eu;
    const ref = (n && unit2(n)) ?? (h && unit2([-h[0], -h[1]]));
    return (ref && unit2([eu[0] + ref[0], eu[1] + ref[1]])) ?? eu;
  };

  const calibrate = (w: Sample[]) => {
    const c = C();
    const S = median2(w.map((s) => s.S)), e = median2(w.map((s) => s.e));
    const ns = w.filter((s) => s.n).map((s) => s.n!), hs = w.filter((s) => s.h).map((s) => s.h!);
    const n = ns.length * 2 >= w.length ? median2(ns) : null;
    const h = hs.length * 2 >= w.length ? median2(hs) : null;
    const qs = w.filter((s) => s.q).map((s) => s.q!), ws = w.filter((s) => s.w !== null).map((s) => s.w!);
    const q = qs.length * 2 >= w.length ? median2(qs) : null;
    const wd = ws.length * 2 >= w.length ? median(ws) : null;
    const rs = w.filter((s) => s.ratio !== null).map((s) => s.ratio!);
    const ratio = rs.length * 2 >= w.length ? Math.max(c.UA_PER_SW_MIN, Math.min(c.UA_PER_SW_MAX, median(rs))) : c.UA_PER_SW;
    const up = upOf(e, n ?? q, h, w.filter((s) => s.pair).length * 2 >= w.length);
    const along = Math.abs(dot2(e, up));
    // The upper arm along the axis is the unit; if it is nearly across the axis (should not happen in the posture), the
    // head height stands in.
    const unit = along > 0.2 * len2(e) ? along / ratio : n ? len2(n) / c.NOSE_PER_SW : len2(e) / ratio;
    const e3s = w.filter((s) => s.e3).map((s) => s.e3!);
    const e3 = e3s.length === w.length ? unit3(e3s.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]] as Vec, [0, 0, 0] as Vec)) : null;
    base = { S, e, n, q, w: wd, h, up, unit, e3 };
    lastUnit = unit;
    if (!axis || base.up[0] * axis[0] + base.up[1] * axis[1] < Math.cos((c.AXIS_MAX_DEG * Math.PI) / 180)) axis = up;
    sDisp.reset(); sArm.reset(); sNose.reset(); fade = switchFader();
  };

  const step = (p: PoseView, t: number, idle: boolean, assume: boolean, relaxed: boolean): CycleSignals => {
    const c = C();
    // Points the camera really sees, not guessed at the picture edge (a cut-off wrist is often placed there).
    const ok = (j: Joint): V2 | null => {
      const v = p.get(j);
      return v && v[1] > c.EDGE && v[1] < 1 - c.EDGE && v[0] > c.EDGE ? v2(v) : null;
    };
    const ls = ok('left_shoulder'), rs = ok('right_shoulder');
    const S = ls && rs ? mean2([ls, rs]) : ls ?? rs;
    const evs: V2[] = [];
    for (const side of ['left', 'right'] as const) {
      const sh = ok(`${side}_shoulder`), el = ok(`${side}_elbow`);
      if (sh && el) evs.push(sub2(el, sh));
    }
    const e = evs.length ? mean2(evs) : null;
    const nosePt = ok('nose');
    const n = nosePt && S ? sub2(nosePt, S) : null;
    // Ears: the head seen from BEHIND (no face). Their midpoint is symmetric, so swapped labels do not matter.
    const le = ok('left_ear'), re = ok('right_ear');
    const earPt = le && re ? mean2([le, re]) : null;
    const q = earPt && S ? sub2(earPt, S) : null;
    const lh = ok('left_hip'), rh = ok('right_hip');
    const H = lh && rh ? mean2([lh, rh]) : lh ?? rh;
    let h = H && S ? sub2(H, S) : null;
    const wrs = (['left_wrist', 'right_wrist'] as const).map(ok);
    const wr = wrs.filter((v): v is V2 => v !== null);
    // 3D: the person's own upper-arm / shoulder-width ratio, and the elbow angle where shoulder, elbow, wrist are seen.
    const W = (j: Joint) => p.world(j);
    let ratio: number | null = null, elbow: number | null = null, reach3: number | null = null, elbow3d = false;
    const sw3 = W('left_shoulder') && W('right_shoulder') ? dist(W('left_shoulder')!, W('right_shoulder')!) : null;
    for (const side of ['left', 'right'] as const) {
      const s3 = W(`${side}_shoulder`), e3 = W(`${side}_elbow`), w3 = W(`${side}_wrist`);
      if (s3 && e3 && sw3 && sw3 > 0.05 && ratio === null) ratio = dist(s3, e3) / sw3;
      const s2 = ok(`${side}_shoulder`), e2 = ok(`${side}_elbow`), w2 = ok(`${side}_wrist`);
      if (elbow === null && s2 && e2 && w2) {
        const use3 = s3 && e3 && w3;
        const [A, B, Cc] = use3 ? [s3!, e3!, w3!] : [[s2[0], s2[1], 0], [e2[0], e2[1], 0], [w2[0], w2[1], 0]] as Vec[];
        elbow = angle(A, B, Cc);
        elbow3d = !!use3;
        // Reach (shoulder-to-wrist / arm length) means something only in 3D: in the picture it depends on the view.
        if (use3) reach3 = dist(A, Cc) / (dist(A, B) + dist(B, Cc));
      }
    }
    // 3D upper-arm direction (shoulder to elbow, unit length), both sides averaged: for the dip arm signal.
    const e3v: Vec[] = [];
    for (const side of ['left', 'right'] as const) {
      const s3 = W(`${side}_shoulder`), e3 = W(`${side}_elbow`);
      const u = s3 && e3 && ok(`${side}_shoulder`) && ok(`${side}_elbow`) ? unit3([e3[0] - s3[0], e3[1] - s3[1], e3[2] - s3[2]]) : null;
      if (u) e3v.push(u);
    }
    const e3 = e3v.length ? unit3(e3v.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]] as Vec, [0, 0, 0] as Vec)) : null;
    const width2 = ls && rs ? len2(sub2(ls, rs)) : null;
    const u0 = base?.unit ?? (e ? len2(e) / c.UA_PER_SW : null);
    const out: CycleSignals = {
      progress: null, full: false, lockout: null, inPosition: null, handsMoved: false,
      view: view(width2 !== null && u0 ? width2 / u0 : null, !!(nosePt ?? ok('left_eye') ?? ok('right_eye'))), source: null, inferred: wr.length === 0, swingX: null,
      partsSeen: S !== null && (e !== null || (base !== null && (n !== null || q !== null))),
      nums: { disp: null, top: c.TOP, arm: null, nose: null, head: null, widthChange: null, pitch: null, elbow, unit: base?.unit ?? null, axis: axis ? deg2(axis) : null, base: base ? [base.S[0], base.S[1]] : null, width: width2 !== null && u0 ? width2 / u0 : null, posture: null },
    };
    if (!S) return out;

    // Jolt: the shoulders (median of a few frames, so one bad frame does not count) moved too fast for a body.
    meds.push(S);
    if (meds.length > c.STILL_FRAMES) meds.shift();
    const m = median2(meds);
    let jolt = false;
    // Over about JOLT_WINDOW_MS, not frame to frame: per-frame medians of noisy points jump about on their own.
    const uj = base?.unit ?? lastUnit ?? u0;
    medHist.push({ S: m, t });
    while (medHist.length > 2 && t - medHist[1].t >= c.JOLT_WINDOW_MS) medHist.shift();
    const old = medHist[0];
    if (uj && t - old.t >= c.JOLT_WINDOW_MS / 2 && t - old.t <= 2 * c.JOLT_WINDOW_MS) {
      jolt = len2(sub2(m, old.S)) / uj / ((t - old.t) / 1000) > c.JOLT_SPEED;
    }
    const moved = hands.map((hm, i) => hm.push(wrs[i], u0 ? c.HAND_SNAP * u0 : null, relaxed)).some(Boolean);
    if (jolt || moved) {
      out.handsMoved = true;
      forget(); medHist = [{ S: m, t }]; meds = [m];
      out.nums.base = null; out.nums.unit = null; out.nums.axis = null;
      return out;
    }

    // Hips are trusted only where a hip can be: below the shoulders by a torso-like distance (a close phone often
    // places invented hips on the belly).
    if (h && base && dot2(h, base.up) > -0.8 * base.unit) h = null;
    const seenPose = e ? posture(e, n ?? q, h) : null;
    out.nums.posture = seenPose;
    // "I'm hanging, start counting" (manual arm): the user says they are in the start posture; a silhouette's arms may
    // not show it. Only the posture is assumed: the stillness the baseline needs is still checked below.
    const pose = e ? (assume ? true : seenPose) : null;

    // A few posture misses in a row (a flickering silhouette) do not restart the baseline wait: the frame is skipped.
    poseMiss = e && pose === false ? poseMiss + 1 : 0;
    const skip = poseMiss > 0 && poseMiss <= SUPPORT.TRACK.POSE_MISS_FRAMES;
    // Baseline: the start posture held still for CAL_MS (set again whenever no attempt runs and it is held again).
    if (skip) { /* keep the window as it is */ } else if ((idle || !base) && e && pose === true) {
      const sample: Sample = { t, S, e, n, q, w: width2, h, ratio, e3, pair: evs.length === 2, p: lastProg, d: lastDisp };
      win.push(sample);
      // Still: nearly every frame near the window's median (one tracking glitch does not restart the wait); else the
      // oldest frames are dropped until it is.
      const still = (w: Sample[]) => {
        const ms = median2(w.map((s) => s.S)), me = median2(w.map((s) => s.e));
        const u = base?.unit ?? len2(me) / c.UA_PER_SW;
        const near = w.filter((s) => len2(sub2(s.S, ms)) <= c.STEADY_POS * u && len2(sub2(s.e, me)) <= c.STEADY_ARM * len2(me)).length;
        return near >= w.length - Math.max(1, Math.floor((1 - c.STEADY_SHARE) * w.length));
      };
      while (win.length > 1 && !still(win)) win.shift();
      if (win.length > 1 && t - win[0].t >= c.CAL_MS) {
        // Re-setting while already set: only from the start shape (arms back where they were), never from a hold at the top.
        // Set again only if the progress also held steady the whole time (a slow small dip or half pull looks still to
        // the position check). Steady, not near 0: a start position set slightly off must still be able to heal.
        const armNow = base ? 1 - dot2(e, axis ?? base.up) / dot2(base.e, axis ?? base.up) : 0;
        const ps = win.map((s) => s.p);
        // And never deeper into the movement (progress or shoulder displacement) than about half the ready zone (a slow,
        // tiny dip held at its bottom);
        // shallower is fine (a start set during getting on heals).
        const calm = ps.every((v) => v !== null) && Math.max(...(ps as number[])) - Math.min(...(ps as number[])) < c.READY_ZONE
          && median(ps as number[]) < c.READY_ZONE / 2 && median(win.map((s) => s.d ?? 0)) < c.READY_ZONE / 2;
        if (!base || (Math.abs(armNow) < c.READY_ZONE && calm)) calibrate(win);
        win = win.slice(-Math.ceil(win.length / 2));
      }
    } else win = [];

    if (!base) { out.inPosition = pose; return out; }
    const b: Baseline = base;
    out.nums.unit = b.unit; out.nums.base = [b.S[0], b.S[1]];
    // Camera pitch from the body (degrees up from level): the hanging upper arm is about vertical, so its 3D direction
    // in camera axes (x right, y down, z away) leans away from the camera by the pitch. Against the picture plane (not
    // picture-up), so a phone held sideways reads the same. Logged and shown, never counted on.
    if (kind === 'pullup' && b.e3) out.nums.pitch = Math.round((Math.atan2(b.e3[2], Math.hypot(b.e3[0], b.e3[1])) * 180) / Math.PI);
    // Signal (d): shoulder width against the start. LOGGED ONLY (weight 0): its sign depends on where the phone is.
    if (width2 !== null && b.w) out.nums.widthChange = Math.round((width2 / b.w - 1) * 1000) / 1000;

    // The dominant motion axis: principal axis of the shoulders' movement, between attempts only.
    hist.push(S);
    if (hist.length > c.AXIS_FRAMES) hist.shift();
    if (idle && hist.length >= 30) {
      const pc = principalAxis(hist);
      if (pc && pc.major >= c.AXIS_MIN * b.unit && pc.major >= c.AXIS_RATIO * pc.minor) {
        const al: V2 = dot2(pc.axis, b.up) >= 0 ? pc.axis : [-pc.axis[0], -pc.axis[1]];
        if (dot2(al, b.up) >= Math.cos((c.AXIS_MAX_DEG * Math.PI) / 180)) axis = al;
      }
    }
    const A = axis ?? b.up, perp: V2 = [-A[1], A[0]];
    out.nums.axis = deg2(A);

    const d = sub2(S, b.S);
    // Picture y points down, "up" vectors point up: displacement up = dot with A.
    const disp = (dir * dot2(d, A)) / b.unit;
    const pd = sDisp.push(disp / c.TOP);
    out.nums.disp = (pd ?? 0) * c.TOP;
    // Arm: elbow height above the shoulders along the axis, against the start (1), to ARM_TARGET at the target.
    let arm: number | null = null;
    // Dips with 3D landmarks: the upper arm turns from hanging down (start) to about level (bottom), whatever the view.
    // From a low phone the shoulders hardly move in the picture (they drop and lean toward the camera), so this
    // leads; standing and bending the elbows keeps the upper arm down and gives nothing.
    const arm3 = kind === 'dip' && e3 && b.e3 ? (1 - Math.max(-1, Math.min(1, dot3(e3, b.e3)))) / (1 - SUPPORT.DIP.ARM3_TARGET) : null;
    if (arm3 !== null) {
      const parts = [arm3];
      if (elbow !== null && elbow3d) parts.push((SUPPORT.DIP.TOP_ELBOW - elbow) / (SUPPORT.DIP.TOP_ELBOW - SUPPORT.DIP.FULL_ELBOW));
      arm = parts.reduce((s, v) => s + v, 0) / parts.length;
    } else if (e) {
      const r = dot2(e, A) / dot2(b.e, A);
      const parts = [(1 - r) / (1 - c.ARM_TARGET)];
      if (kind === 'pullup' && reach3 !== null) parts.push((1 - Math.min(1, reach3 / 0.99)) / (1 - SUPPORT.PULLUP.REACH_TOP));
      // The elbow angle only from 3D: in the picture it depends on the view (seen from the front a dip barely bends it).
      if (kind === 'dip' && elbow !== null && elbow3d) parts.push((SUPPORT.DIP.TOP_ELBOW - elbow) / (SUPPORT.DIP.TOP_ELBOW - SUPPORT.DIP.FULL_ELBOW));
      arm = parts.reduce((s, v) => s + v, 0) / parts.length;
    }
    const pa = arm === null ? null : sArm.push(arm);
    if (arm === null) sArm.reset();
    out.nums.arm = pa;
    let pn: number | null = null;
    // Head: the nose (face seen), else the ear midpoint (seen from behind), each against its own start.
    const head = n && b.n ? { pt: nosePt!, at: b.n } : q && b.q && !n ? { pt: earPt!, at: b.q } : null;
    if (head) {
      const nd = (dir * dot2(sub2(sub2(head.pt, b.S), head.at), A)) / b.unit;
      pn = sNose.push(nd / c.TOP);
      if (n) out.nums.nose = (pn ?? 0) * c.TOP;
      out.nums.head = (pn ?? 0) * c.TOP;
    } else sNose.reset();
    if (pd === null) return out;
    // Pull-ups: the shoulder rise sets the depth, the arms need ARM_SHARE of theirs. Dips (2D): the other way round.
    const raw = arm3 !== null && pa !== null ? pa
      : pa !== null ? (kind === 'pullup' ? Math.min(pd, pa / SUPPORT.PULLUP.ARM_SHARE) : Math.min(pd / SUPPORT.DIP.ARM_SHARE, pa)) : pn !== null ? Math.min(pd, pn) : pd;
    out.source = arm3 !== null ? 'world' : pa !== null ? (elbow !== null ? 'blend' : '2d') : 'shoulders';
    out.nums.used = arm3 !== null ? 'arm' : pa !== null ? 'arm' : pn !== null ? 'nose' : 'shoulders';
    out.progress = fade(pa !== null ? 'arm' : pn !== null ? 'nose' : 'shoulders', Math.max(-0.5, Math.min(1.5, raw)));
    out.full = out.progress >= 1;
    // Straight arms: only when the wrists are seen (never held against the user otherwise).
    out.lockout = elbow !== null ? elbow >= c.LOCK_ELBOW : null;
    // Off the bar / not doing the exercise: dropped well below the hang, or shoulders and arms disagree a lot
    // (jumped up with straight arms, walking with the arms down, the phone slid slowly).
    const off = (kind === 'pullup' && disp <= -c.OFF_DROP) || (arm3 === null && pa !== null && Math.abs(pd - pa) >= c.OFF_GAP);
    out.inPosition = !off;
    // Swing: the hips sideways against the shoulders (from the start), else the shoulders themselves.
    // Never mixed within a set: with hips at the start, hips only (a frame without them says nothing).
    out.swingX = b.h ? (h ? dot2(sub2(h, b.h), perp) / b.unit : null) : dot2(d, perp) / b.unit;
    return out;
  };

  return {
    kind,
    reset() { forget(); hands.forEach((h) => h.reset()); view = viewTracker(C().FRONT_WIDTH); },
    push(p, t, idle = true, assume = false, relaxed = false) {
      const out = step(p, t, idle, assume, relaxed);
      lastProg = out.progress;
      lastDisp = out.nums.disp === null || out.progress === null ? null : out.nums.disp / out.nums.top;
      return out;
    },
  };
}

/** Pull-ups: see createMotionModel. */
export const createPullupModel = (): CycleModel => createMotionModel('pullup');
/** Dips: see createMotionModel. */
export const createDipModel = (): CycleModel => createMotionModel('dip');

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

/**
 * The counter's state in one frame, for tuning from landmark files: NOT_READY (not yet still in the start position),
 * READY (in the start position), MOVING (an attempt runs), then on the frame an attempt ends: COUNTED, NOT_COUNTED
 * (a real attempt the user is told about) or SILENT (too small, a spike, merged with the last fail, or dropped).
 */
export type CycleState = 'NOT_READY' | 'READY' | 'MOVING' | 'COUNTED' | 'NOT_COUNTED' | 'SILENT';

/**
 * The counting session around the cycles. IDLE: not in the start posture (or a glitch / another body). ARMED: the
 * hang / support held ARM_MS with the body steady (the baseline and READY come next). COUNTING: cycles can run.
 * PAUSED: tracking lost longer than FREEZE_MS; the open cycle was dropped, a REARM_MS hang starts again. A cycle exists
 * only in COUNTING, and nothing (counted, partial, not counted) is ever emitted outside it.
 */
export type SessionState = 'IDLE' | 'ARMED' | 'COUNTING' | 'PAUSED';

/**
 * One line of the debug trace (?debug=1, and the landmarks file), per frame: the state, the progress and what it is
 * made of: shoulder displacement against its threshold (shoulder widths), arm progress, nose displacement, elbow angle
 * (wrists seen), the baseline shoulder point, the up axis (degrees from picture-up) and the unit; then the session,
 * the rest level, the excursion e = progress - rest, the cycle's peak, R_ref, the count and commit thresholds, the torso
 * scale L and why a cycle or the session was dropped.
 */
export type TraceRow = {
  t: number; state: CycleState; phase: Phase; gate: boolean; progress: number | null; full: boolean; lockout: boolean | null;
  disp: number | null; top: number; arm: number | null; nose: number | null; elbow: number | null;
  base: [number, number] | null; axis: number | null; unit: number | null;
  view: BodyView | null; event: string | null;
  sess: SessionState; rest: number | null; e: number | null; peak: number | null; rref: number | null;
  countAt: number | null; commitAt: number | null; L: number | null; why: string | null;
  /**
   * Arming (while the gate is closed): the reason shown, the median raw visibility of the shoulders and elbows, whether
   * the relaxed (backlit / low visibility) thresholds are on, the lighting flag, the drift (L), the posture check, how
   * long the start posture has been held (ms), and whether the user pressed the manual arm.
   */
  gateWhy?: GateReason | null; vis?: number | null; relaxed?: boolean; light?: 'backlit' | 'dark' | null;
  drift?: number | null; posture?: boolean | null; steadyMs?: number | null; manual?: boolean;
  /**
   * Back / low view: camera pitch (degrees up) and its source, which signals set the progress ('arm', 'nose' =
   * head, 'shoulders'), the head and shoulder-width signals, and the left/right pairs swapped back this frame.
   */
  pitch?: number | null; pitchSrc?: 'sensor' | 'body' | null; used?: 'arm' | 'nose' | 'shoulders' | null;
  head?: number | null; widthChange?: number | null; swapped?: string | null;
};

const r3 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
const r1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

/** Joints with visibility above 0 only (hidden ones removed), for geometry that ignores visibility. */
const seenOnly = (f: Frame): Frame => ({ ...f, j: Object.fromEntries(Object.entries(f.j).filter(([, l]) => l && l[3] > 0)) as Frame['j'] });

export type CycleOptions = {
  /** STRICT return (the #28 rule: back near rest with straight arms). Default: config TRACK.RETURN_STRICT (off). */
  strict?: boolean;
  /** Picture width / height, for the edge check. null / unset: the right edge is not checked. */
  aspect?: number | null;
};

/**
 * The counter for pull-ups and dips. Same outside as the rep counter (engine.ts createRepCounter delegates here),
 * plus the position gate, a per-frame trace and per-rep cues.
 *
 * Session (see SessionState): IDLE --(start posture + steady + body in view, ARM_MS)--> ARMED --(baseline set, still
 * READY_MS)--> COUNTING. A glitch (body scale jump, a joint jumping, i.e. another person or a tracking error) drops
 * everything back to IDLE; tracking lost past FREEZE_MS = PAUSED.
 *
 * Signal: the model's progress (0 = start, 1 = target), 1 Euro filtered, minus the REST level (where the body really
 * rests lately) = the excursion e.
 *   waiting (NOT_READY) --(armed, baseline set, e near 0 and steady for READY_MS)--> up (READY)
 *   up --(e >= START, and NEXT_RISE above the low point since the last rep, HOLD frames)--> goingDown (MOVING)
 *   goingDown --(target reached)--> bottom; --(fell back RETURN_DROP / 2 from the peak)--> goingUp
 *   goingUp, GENEROUS (default) --(e <= RETURN_FRAC x this cycle's peak, HOLD frames)--> up: judged once
 *   goingUp, STRICT --(e <= REST, arms straight, HOLD frames)--> up: judged once; or, after a real return, a rise again
 *            judges it ("go all the way down" / "lock out") and the next one begins
 *
 * Judging: bar and wrists seen = the target (chin over the bar / 90° dip). Pull-ups with the wrists cut off
 * (range-based): counted at COUNT_FRAC of R_ref (the person's own range) and never under COUNT_MIN torso lengths;
 * under NOISE silent; in between one "partial" tip. Fails within MERGE_MS of the last fail merge into it.
 */
/**
 * The signals and their weights, for the debug view and the Save landmarks file. Progress = the smaller of the
 * shoulder rise (a) and the arms (c) (or the head (b) when the elbows are hidden); the shoulder width (d) is logged with
 * weight 0 (its sign depends on where the phone is).
 */
export function signalsText(used: 'arm' | 'nose' | 'shoulders' | null, kind: CycleKind): string | null {
  if (used === null) return null;
  const a = 'a shoulders 1', d = 'd width 0 (logged)';
  if (used === 'arm') return `${a}, c elbows 1 (${kind === 'pullup' ? 'the smaller' : 'arms lead'}), b head 0, ${d}`;
  if (used === 'nose') return `${a}, b head 1 (the smaller), c elbows hidden, ${d}`;
  return `${a} only (elbows and head hidden), ${d}`;
}

export function createCycleCounter(
  ex: RepExercise, model: CycleModel, rules: { MIN_REP_MS: number; TOO_FAST: string }, viewOf: (f: Frame) => PoseView,
  opts: CycleOptions = {},
) {
  const kind = model.kind;
  const K = cfgOf(kind);
  const TR = SUPPORT.TRACK;
  const strict = opts.strict ?? TR.RETURN_STRICT;
  // Progress per torso length (the amplitude thresholds are in torso lengths, the signal in progress units).
  const PER_L = TR.TORSO_PER_SW / (kind === 'pullup' ? SUPPORT.PULLUP.TOP : SUPPORT.DIP.TOP);
  const { top, bottom } = ex.primary;
  let phase: Phase = 'waiting';
  let repNo = 0, skipped = 0;
  let angleNow: number | null = null;
  let sig: CycleSignals | null = null;
  let gate = false, lostSince: number | null = null;
  // session
  const vis = createVisFilter(opts.aspect ?? null);
  const scale = createBodyScale();
  // Left / right kept consistent (a detector seeing a back can flip the labels): before anything tracks a joint.
  const chir = createChirality();
  const drift = createDrift(TR.ARM_MS);
  const rest = createRest();
  const makeEuro = () => oneEuro({ minCutoff: TR.EURO_MIN_CUTOFF, beta: TR.EURO_BETA / PER_L, resetMs: TR.FREEZE_MS });
  let euro = makeEuro();
  let paused = false, armSince: number | null = null, lastSeenT: number | null = null;
  // Backlit / low-visibility relaxing, the reason shown while not armed, the manual arm.
  let light: LightFlags = { backlit: false, dark: false };
  let sensorPitch: number | null = null;
  let lightSince: number | null = null; // when the light turned bad (the tip is shown for LIGHT.TIP_MS from then)
  let visWin: { t: number; v: number }[] = [];
  let visNow: number | null = null, relaxed = false, driftNow: number | null = null;
  let reasonWin: { t: number; r: GateReason }[] = [];
  let reasonNow: GateReason | null = null;
  let manual = false, notArmedSince: number | null = null, lastT = 0;
  let postureWin: { t: number; p: boolean }[] = [];
  let eNow: number | null = null, restNow: number | null = null, L: number | null = null;
  let rref = TR.RANGE_PRIOR * PER_L;
  // Identity checks within COUNTING: the axis at READY, the shoulders at the attempt's start (along / sideways travel),
  // and the body just before a tracking gap.
  let readyAxis: number | null = null;
  let att0: [number, number] | null = null, alongMax = 0, sideMax = 0;
  let beforeGap: { S: [number, number]; L: number } | null = null;
  let lastS: [number, number] | null = null;
  let sBuf: [number, number][] = [];
  let sizeBuf: number[][] = [[], []];
  let sizeAt: (number | null)[] = [null, null];
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  // attempt state
  // peak: of e (rest-relative, drives the cycle and the range rule); peakX: of the filtered progress itself (the depth
  // and chin judgments are against the calibrated start, not a rest level that noise can pull below it).
  let peak = -Infinity, peakX = -Infinity, valley = Infinity, fullFrames = 0, attemptT = 0, lastEndT: number | null = null;
  let xfNow: number | null = null;
  let riseRun = 0, startRun = 0, lockedRun = 0, frames = 0, wristless = 0;
  // Lowest e since the last rep ended: the next attempt must rise NEXT_RISE above it (generous return).
  let low = 0;
  // READY: since when the start position has been held, and the progress range over that time (steadiness).
  let readySince: number | null = null, readyMin = Infinity, readyMax = -Infinity, readyAvg = 0, swingLo = 0, swingHi = 0;
  let lastFailT: number | null = null;
  /** Why the attempt that just ended was silent (for the trace). */
  let silentWhy: string | null = null;
  let swingMin = Infinity, swingMax = -Infinity, dispMax = -Infinity, armMax = -Infinity, elbowMin = Infinity;
  let trace: TraceRow[] = [];
  const cues: CycleCues[] = [];
  const decisions: Decision[] = [];
  const decide = (t: number, kind: Decision['kind'], reason: string | null, excursion: number | null) => {
    decisions.push({ at_ms: t, kind, reason, excursion, need: kind === 'silent' || kind === 'not_counted' ? `${kind === 'silent' ? 'attempt' : 'count'} needs ${Math.round((kind === 'silent' ? K.FAIL_MIN : 1) * 100)}% of the way` : null });
    if (decisions.length > 400) decisions.shift();
  };

  const toAngle = (x: number) => top - Math.max(-0.3, Math.min(1.3, x)) * (top - bottom);
  const inAttempt = () => phase === 'goingDown' || phase === 'bottom' || phase === 'goingUp';
  const countAt = () => Math.max(TR.COUNT_FRAC * rref, TR.COUNT_MIN * PER_L);
  const rangeNow = () => kind === 'pullup' && frames > 0 && wristless / frames >= TR.RANGE_SHARE;

  const beginAttempt = (x: number, t: number) => {
    phase = 'goingDown'; peak = x; peakX = xfNow ?? x; valley = Infinity; fullFrames = 0; attemptT = t;
    riseRun = lockedRun = 0; frames = wristless = 0; att0 = lastS; alongMax = sideMax = 0;
    swingMin = Infinity; swingMax = -Infinity; dispMax = -Infinity; armMax = -Infinity; elbowMin = Infinity;
  };
  const dropAttempt = () => { phase = 'waiting'; peak = peakX = -Infinity; valley = Infinity; riseRun = startRun = lockedRun = 0; low = 0; readyAxis = null; att0 = null; beforeGap = null; };
  /** Back to IDLE (or PAUSED): the open cycle, the baseline, the filter and the rest level are all forgotten. */
  const closeSession = (pause: boolean) => {
    dropAttempt(); sizeAt = [null, null]; gate = false; lostSince = null; armSince = null; readySince = null;
    // A manual arm is for this hang only: anything that closes the session (other than a short tracking pause) needs a
    // new press, so a later walk-in or getting off and on again is never armed by an old press.
    if (!pause) manual = false;
    paused = pause; euro = makeEuro(); rest.reset(); drift.reset();
  };

  /** Judge the attempt that just ended. `locked` = the arms got straight at its end. null = silent (see silentWhy). */
  const judgeAttempt = (t: number, locked: boolean): RepEvent | null => {
    const full = fullFrames >= K.FULL_FRAMES;
    const range = rangeNow();
    // Range-based: the excursion from the rest level; otherwise the depth against the calibrated start.
    const amp = range ? peak : peakX;
    silentWhy = null;
    // A short dip in the signal that never reached the target is a spike. A real rep that reached it is always
    // judged, however quick: then the too-fast rule below says so instead of the rep vanishing.
    if (!full && t - attemptT < K.MIN_ATTEMPT_MS) { silentWhy = 'too short'; return null; }
    // The shoulders went mostly sideways: the body (or the tracker) moved across the picture, not up and down.
    if (kind === 'pullup' && L !== null && sideMax > TR.SIDE_MIN * L && sideMax > TR.SIDE_RATIO * alongMax) { silentWhy = `moved sideways (${(sideMax / L).toFixed(2)} L), not a rep`; return null; }
    if (range) {
      if (!full && amp < TR.NOISE * PER_L) { silentWhy = `under the noise floor (${(amp / PER_L).toFixed(2)} L)`; return null; }
      // The whole body shifted but the arms did not bend (the phone moved): not a rep. Only when the elbows were seen.
      if (kind === 'pullup' && Number.isFinite(armMax) && armMax < TR.ARM_AGREE * amp) { silentWhy = `arms did not bend (${(armMax / amp).toFixed(2)} of the travel): picture moved, not a rep`; return null; }
    } else if (!full && amp < K.FAIL_MIN) { silentWhy = `too small (${Math.round(amp * 100)}%)`; return null; }
    let valid: boolean, reason: string | null, score: number;
    const swing = Number.isFinite(swingMax) ? swingMax - swingMin : null;
    if (kind === 'pullup') {
      const enough = range ? full || amp >= countAt() : full;
      if (!enough) [valid, reason, score] = [false, range ? PULLUP_REASONS.partial : PULLUP_REASONS.chin, 0];
      else if (!locked) [valid, reason, score] = [false, PULLUP_REASONS.hang, 0];
      else if (swing !== null && swing > SUPPORT.PULLUP.SWING) [valid, reason, score] = [true, PULLUP_REASONS.swing, SUPPORT.PULLUP.SWING_SCORE];
      else [valid, reason, score] = [true, null, 1];
      // The person's own range: counted peaks only, kept within RANGE_MIN..RANGE_MAX (partials cannot drag it down).
      if (valid && range) rref = Math.max(TR.RANGE_MIN * PER_L, Math.min(TR.RANGE_MAX * PER_L, rref + TR.RANGE_EMA * (amp - rref)));
    } else {
      const deep = full || amp >= 1;
      if (!deep && amp < SUPPORT.DIP.MIN_DEPTH) [valid, reason, score] = [false, DIP_REASONS.shallow, 0];
      else if (!locked) [valid, reason, score] = [false, DIP_REASONS.lockout, 0];
      else if (!deep) [valid, reason, score] = [true, DIP_REASONS.partial, Math.round((0.6 + 0.4 * amp) * 100) / 100];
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
    const ang: Record<string, number> = { progress_peak: Math.round(amp * 100) / 100 };
    if (Number.isFinite(elbowMin)) ang.elbow_min = Math.round(elbowMin);
    if (swing !== null) ang.swing = Math.round(swing * 100) / 100;
    cues.push({
      rep: repNo, kind, view: sig?.view ?? null, peak: Math.round(amp * 1000) / 1000,
      dispMax: Number.isFinite(dispMax) ? r3(dispMax) : null,
      armMax: Number.isFinite(armMax) ? r3(armMax) : null,
      elbowMin: Number.isFinite(elbowMin) ? r1(elbowMin) : null,
      elbowEnd: r1(sig?.nums.elbow),
      swing: r3(swing), axis: r1(sig?.nums.axis), unit: r3(sig?.nums.unit),
      ms: Math.round(t - attemptT),
      rangeBased: range, rest: r3(restNow), rref: r3(rref), L: r3(L),
      pitch: sensorPitch ?? sig?.nums.pitch ?? null, signals: signalsText(sig?.nums.used ?? null, kind),
    });
    return { rep_no: repNo, valid, reason, form_score: score, angles: ang };
  };

  const session = (): SessionState => (!gate ? (paused ? 'PAUSED' : 'IDLE') : phase === 'waiting' ? 'ARMED' : 'COUNTING');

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
    get armed() { return gate && phase !== 'waiting'; },
    get decisions(): readonly Decision[] { return decisions; },
    get session(): SessionState { return session(); },
    /**
     * Pull-ups counted from the body's own range: the bar and the wrists are not in the picture, so chin-over-bar can't
     * be seen. The screen says so ("Counted by your range (bar not in view)") instead of claiming it.
     */
    get rangeBased() { return kind === 'pullup' && gate && phase !== 'waiting' && ((sig?.inferred ?? false) || sig?.view === 'back'); },
    /** The label to show while rangeBased: the back-view one when seen from behind. */
    get rangeLabel(): string { return sig?.view === 'back' ? RANGE_BACK_LABEL : RANGE_LABEL; },
    /** What to do now, before attempts can start (null once ready). */
    get tip(): string | null {
      if (!gate && reasonNow) return reasonNow === 'arms' ? (kind === 'pullup' ? GATE_TIPS.armsPullup : GATE_TIPS.armsDip) : GATE_TIPS[reasonNow];
      if (!gate && sig && !sig.partsSeen) return PLACE_TIP;
      if (!gate) return kind === 'pullup' ? HANG_TIP : DIP_SUPPORT_TIP;
      if (phase === 'waiting') return kind === 'pullup' ? PULLUP_READY_TIP : DIP_READY_TIP;
      return null;
    },
    /** Why the gate is not armed (null when armed or nothing seen yet). */
    get gateReason(): GateReason | null { return gate ? null : reasonNow; },
    /** Offer "I'm hanging, start counting": not armed for MANUAL_AFTER_MS with the body seen, not pressed yet. */
    get manualOffered(): boolean { return !gate && !manual && notArmedSince !== null && lastT - notArmedSince >= TR.MANUAL_AFTER_MS; },
    get manual(): boolean { return manual; },
    /**
     * The user says they are hanging (supported). Waives the start-posture and steady-time checks only: the gate still
     * opens only on a frame with a shoulder seen, the body scale in range and no drift (walking), and every identity /
     * tracking check stays on. Cleared when the session closes.
     */
    armNow() { if (!gate) manual = true; },
    /**
     * Optional phone tilt from the motion sensor (degrees up from level; null = none or no permission). Wins over the
     * estimate from the body. Only shown and logged: never decides a rep.
     */
    setCameraPitch(deg: number | null) { sensorPitch = deg === null || !Number.isFinite(deg) ? null : Math.round(deg); },
    /** Camera pitch (degrees up from level) and where it came from. */
    get pitch(): { deg: number | null; src: 'sensor' | 'body' | null } {
      if (sensorPitch !== null) return { deg: sensorPitch, src: 'sensor' };
      const b = sig?.nums.pitch ?? null;
      return { deg: b, src: b === null ? null : 'body' };
    },
    /** Phone low and tilted up (pitch at or over BACK.LOW_PITCH_DEG). null = can't tell. */
    get lowCamera(): boolean | null { const d = this.pitch.deg; return d === null ? null : d >= SUPPORT.BACK.LOW_PITCH_DEG; },
    /** The web lighting check: backlit / too dark relaxes the arm-joint thresholds (never the walking checks). */
    setLight(l: LightFlags) { light = { backlit: !!l.backlit, dark: !!l.dark }; },
    /** The position gate (hanging / supported, held about a second). */
    get gate(): boolean | null { return sig?.inPosition === null && !gate ? null : gate; },
    get trace(): TraceRow[] { return trace.map((r) => ({ ...r })); },
    get cues(): CycleCues[] { return cues.map((c) => ({ ...c })); },
    /** Live numbers for the debug view. */
    get debug(): Record<string, number | string | boolean | null> {
      const n = sig?.nums;
      const last = trace.at(-1);
      return {
        state: last?.state ?? 'NOT_READY', session: session(), gate, progress: r3(sig?.progress), full: sig?.full ?? null, lockout: sig?.lockout ?? null,
        rest: r3(restNow), e: r3(eNow), cycle_peak: Number.isFinite(peak) ? r3(peak) : null, r_ref: r3(rref),
        count_at: kind === 'pullup' ? r3(countAt()) : null, commit_at: Number.isFinite(peak) && !strict ? r3(TR.RETURN_FRAC * peak) : null,
        return_mode: strict ? 'strict' : 'generous', torso_L: r3(L), why: last?.why ?? null,
        gate_reason: gate ? null : reasonNow, arm_vis: r3(visNow), relaxed, gate_light: light.backlit ? 'backlit' : light.dark ? 'dark' : 'ok',
        drift_L: r3(driftNow), overhead: sig?.nums.posture ?? null, steady_ms: armSince === null || gate ? null : Math.round(lastT - armSince),
        manual,
        baseline: n?.base ? `${r3(n.base[0])}, ${r3(n.base[1])}` : null,
        axis_deg: r1(n?.axis), disp_sw: r3(n?.disp), top_sw: n?.top ?? null,
        disp_of_top: n && n.disp !== null ? r3(n.disp / n.top) : null,
        arm: r3(n?.arm), nose_sw: r3(n?.nose), elbow_deg: r1(n?.elbow), unit: r3(n?.unit),
        view: sig?.view ?? null, pitch_deg: this.pitch.deg, pitch_src: this.pitch.src, low_camera: this.lowCamera,
        head_sw: r3(n?.head), width_change: r3(n?.widthChange), signals: signalsText(n?.used ?? null, kind),
        range_based: this.rangeBased, label_swaps: chir.swaps,
      };
    },
    measureOf(_id: string) { return null; },
    reset() {
      closeSession(false); lastFailT = null; lastSeenT = null; model.reset(); vis.reset(); scale.reset(); chir.reset();
      visWin = []; reasonWin = []; reasonNow = null; notArmedSince = null;
    },

    push(input: Frame): RepEvent | null {
      const frame = chir.push(input);
      const t = frame.t;
      let why: string | null = null;
      let event: string | null = null;
      lastT = t;
      // Backlit / low visibility: the shoulders' and elbows' own visibility (raw, in the picture) over LOW_VIS_MS, or the
      // lighting check. Relaxed = lower admission for the arm joints and a longer hold (never the walking checks).
      const armVis = (['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow'] as const).map((k) => frame.j[k]?.[3]).filter((v): v is number => v !== undefined);
      if (armVis.length) visWin.push({ t, v: med(armVis) });
      while (visWin.length && t - visWin[0].t > TR.LOW_VIS_MS) visWin.shift();
      visNow = visWin.length ? med(visWin.map((w) => w.v)) : null;
      relaxed = light.backlit || light.dark || (visNow !== null && visNow < TR.LOW_VIS && visNow >= TR.LOW_VIS_MIN);
      // Visibility with hysteresis, edge guesses removed; then the body scale and the glitch check.
      const f = vis.push(frame, relaxed);
      const body = scale.push(plausibleHips(seenOnly(f)));
      L = body.L;
      const ls = f.j.left_shoulder, rs = f.j.right_shoulder;
      const S0: [number, number] | null = ls && ls[3] > 0 && rs && rs[3] > 0 ? [(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2]
        : ls && ls[3] > 0 ? [ls[0], ls[1]] : rs && rs[3] > 0 ? [rs[0], rs[1]] : null;
      // Median of the last few shoulder points: travel is measured on this (one noisy frame is not travel).
      if (S0) { sBuf.push(S0); if (sBuf.length > TR.DRIFT_MEDIAN) sBuf.shift(); } else sBuf = [];
      const S: [number, number] | null = S0 ? [med(sBuf.map((p) => p[0])), med(sBuf.map((p) => p[1]))] : null;
      if (body.glitch) {
        why = (inAttempt() ? 'cycle dropped: ' : 'reset: ') + body.glitch;
        if (inAttempt()) event = 'glitch: attempt dropped';
        closeSession(false); model.reset();
      }
      sig = model.push(viewOf(f), t, phase === 'waiting' || phase === 'up', manual, relaxed);
      if (sig.handsMoved && gate) { why ??= 'hands or picture moved: start again'; if (inAttempt()) event = 'gate lost: attempt dropped'; closeSession(false); }
      const x = sig.progress;
      if (x !== null) lastSeenT = t;
      // Tracking loss tiers: up to HOLD_GAP_MS and up to FREEZE_MS nothing changes (no count, no drop); longer = PAUSED.
      const gap = lastSeenT === null ? Infinity : t - lastSeenT;
      if (x === null && gate && gap > TR.FREEZE_MS) {
        why = inAttempt() ? 'cycle dropped: tracking lost' : 'paused: tracking lost';
        if (inAttempt()) event = 'gate lost: attempt dropped';
        closeSession(true);
      }
      // Identity within COUNTING. Back from a gap somewhere else or at another size: whatever was open is not this rep.
      if (x !== null && S && beforeGap && L !== null && inAttempt()) {
        const moved = Math.hypot(S[0] - beforeGap.S[0], S[1] - beforeGap.S[1]) / beforeGap.L;
        const sized = Math.abs(L / beforeGap.L - 1);
        if (moved > TR.RESUME_JUMP || sized > TR.RESUME_SCALE) { why = `cycle dropped: back from a gap ${moved > TR.RESUME_JUMP ? `${moved.toFixed(2)} L away` : `${Math.round(sized * 100)}% bigger or smaller`}`; event = 'gate lost: attempt dropped'; dropAttempt(); }
      }
      if (x !== null) beforeGap = S && L !== null ? { S, L } : null;
      // The motion axis turned (the model re-aims it at the shoulders' movement between attempts): not the hang's
      // up-down any more, so READY again before anything counts.
      const axNow = sig.nums.axis;
      if (gate && phase !== 'waiting' && readyAxis !== null && axNow !== null) {
        const turn = Math.abs(((axNow - readyAxis + 540) % 360) - 180);
        if (turn > TR.AXIS_JUMP_DEG) {
          why = `${inAttempt() ? 'cycle dropped' : 'not ready'}: the motion axis turned ${Math.round(turn)}°`;
          if (inAttempt()) event = 'gate lost: attempt dropped';
          dropAttempt();
        }
      }
      // The body's own size during an attempt, against L: someone nearer the lens took over (a tracker slides, so no
      // single frame jumps). Median of a few frames.
      // Like with like: the torso against the torso, the shoulder width against the shoulder width, each as at the
      // attempt's start (median of a few frames), and only while it is a sizable share of L (side-on the width is ~0).
      for (const [i, v] of [body.torso, body.sw].entries()) {
        if (v !== null) { sizeBuf[i].push(v); if (sizeBuf[i].length > TR.DRIFT_MEDIAN) sizeBuf[i].shift(); } else sizeBuf[i] = [];
      }
      const sizeNow = sizeBuf.map((b) => (b.length >= 3 ? med(b) : null));
      if (inAttempt() && L !== null) {
        for (const i of [0, 1]) {
          const a = sizeAt[i], b = sizeNow[i];
          if (a === null || b === null || a < 0.5 * L || b < 0.5 * L) continue;
          const sz = b / a - 1;
          if (Math.abs(sz) > TR.SCALE_DRIFT) {
            why = `cycle dropped: ${i ? 'shoulder width' : 'torso'} ${Math.round(Math.abs(sz) * 100)}% ${sz > 0 ? 'bigger' : 'smaller'} than at the start (someone else?)`;
            event = 'gate lost: attempt dropped'; dropAttempt(); break;
          }
        }
      }
      if (!inAttempt()) sizeAt = sizeNow.map((v, i) => v ?? sizeAt[i]);
      // Along / sideways travel of the shoulders in this attempt (axis as at READY).
      if (inAttempt() && att0 && S && axNow !== null) {
        const a = (axNow * Math.PI) / 180, up: [number, number] = [Math.sin(a), -Math.cos(a)];
        const dx = S[0] - att0[0], dy = S[1] - att0[1];
        alongMax = Math.max(alongMax, Math.abs(dx * up[0] + dy * up[1]));
        sideMax = Math.max(sideMax, Math.abs(-dx * up[1] + dy * up[0]));
      }
      if (S) lastS = S;
      // Arming: the start posture, a shoulder admitted, the body scale in range and not drifting (walking), for ARM_MS
      // (REARM_MS after a pause). In: out of the posture for LOST ms closes it again.
      const d = drift.push(body.anchor, t, body.L);
      driftNow = d;
      if (light.backlit || light.dark) lightSince ??= t; else lightSince = null;
      if (!gate) {
        const shoulder = vis.has('left_shoulder') || vis.has('right_shoulder');
        // Manual arm: the posture is taken as said (the model assumes it too); stillness and no walking are not.
        // Relaxed (backlit): the posture by vote over POSTURE_VOTE_MS (a flickering figure), else this frame's.
        if (sig.inPosition !== null) postureWin.push({ t, p: sig.inPosition });
        while (postureWin.length && t - postureWin[0].t > TR.POSTURE_VOTE_MS) postureWin.shift();
        const voted = postureWin.length >= 3 && postureWin.filter((w) => w.p).length >= TR.POSTURE_SHARE * postureWin.length;
        const posed = manual ? sig.inPosition !== false : relaxed ? voted : sig.inPosition === true;
        const still = !sig.handsMoved && !body.glitch && d !== null && d <= TR.ARM_DRIFT;
        const ok = posed && shoulder && body.scaleOk && still;
        // A shoulder and an elbow placed by the model at all (even at low confidence): then it is "can't see well"
        // (light, clothes), not "move the phone".
        const placed = (k: Joint) => (frame.j[k]?.[3] ?? 0) >= TR.LOW_VIS_MIN;
        const placedArms = (placed('left_shoulder') || placed('right_shoulder')) && (placed('left_elbow') || placed('right_elbow'));
        // The one reason, in order (see GateReason).
        const lightTip = lightSince !== null && t - lightSince < SUPPORT.LIGHT.TIP_MS;
        const code: GateReason = lightTip ? 'light'
          : !sig.partsSeen || !shoulder || (sig.inPosition === null && !manual) ? (placedArms ? 'parts' : 'place')
          : !body.scaleOk ? 'place'
          : !still ? 'moving'
          : !posed ? 'arms' : 'steady';
        if (S0 || sig.partsSeen) {
          reasonWin.push({ t, r: code });
          notArmedSince ??= t;
        }
        while (reasonWin.length && t - reasonWin[0].t > TR.REASON_MS) reasonWin.shift();
        if (reasonWin.length) {
          const n: Partial<Record<GateReason, number>> = {};
          for (const w of reasonWin) n[w.r] = (n[w.r] ?? 0) + 1;
          // The most frequent; a tie goes to the latest.
          reasonNow = [...reasonWin].reverse().reduce((b, w) => ((n[w.r] ?? 0) > (n[b] ?? 0) ? w.r : b), reasonWin[reasonWin.length - 1].r);
        }
        if (ok) {
          armSince ??= t;
          const need = manual ? 0 : paused ? TR.REARM_MS : relaxed ? TR.RELAX_ARM_MS : TR.ARM_MS;
          if (t - armSince >= need) { gate = true; paused = false; lostSince = null; reasonWin = []; reasonNow = null; notArmedSince = null; if (manual) why ??= 'armed by hand (I\u2019m hanging)'; }
        } else {
          armSince = null;
          if (!why && (sig.inPosition === true || manual)) {
            why = !shoulder ? 'not armed: shoulders not seen' : !body.scaleOk ? 'not armed: body too small or too big in the picture'
              : d !== null && d > TR.ARM_DRIFT ? `not armed: moving (${d.toFixed(2)} L)` : null;
          }
        }
      } else if (sig.inPosition === false) {
        lostSince ??= t;
        if (t - lostSince >= K.lost) { why = inAttempt() ? 'cycle dropped: left the start posture' : null; if (inAttempt()) event = 'gate lost: attempt dropped'; closeSession(false); }
      } else if (sig.inPosition === true) lostSince = null;

      // The signal: filtered progress minus the rest level.
      eNow = null;
      if (x !== null && gate) {
        const xf = euro(x, t);
        xfNow = xf;
        restNow = rest.push(xf, t);
        eNow = xf - restNow;
      } else if (!gate) restNow = null;
      const e = eNow;
      // READY: after the baseline is set (the model already needed CAL_MS still in the start posture), e (slowly
      // averaged, so tracking noise does not reset it) within READY_ZONE and moving less than STEADY, the body moving
      // sideways less than STEADY_SWING, for READY_MS. Straight arms are NOT needed. Any frame past START restarts it.
      let readyHeld = false;
      if (gate && sig.inPosition === true && e !== null && e < K.START) {
        const sw = sig.swingX ?? 0;
        readyAvg = readySince === null ? e : readyAvg + 0.15 * (e - readyAvg);
        if (readySince === null) { readySince = t; readyMin = readyMax = readyAvg; swingLo = swingHi = sw; }
        readyMin = Math.min(readyMin, readyAvg); readyMax = Math.max(readyMax, readyAvg);
        swingLo = Math.min(swingLo, sw); swingHi = Math.max(swingHi, sw);
        if (readyAvg > K.READY_ZONE || readyMax - readyMin > K.STEADY || swingHi - swingLo > K.STEADY_SWING) {
          readySince = t; readyMin = readyMax = readyAvg; swingLo = swingHi = sw;
        }
        readyHeld = t - readySince >= K.READY_MS;
      } else readySince = null;
      let rep: RepEvent | null = null;
      if (!gate) {
        if (phase !== 'waiting') { event ??= 'gate lost: attempt dropped'; dropAttempt(); }
      } else if (e === null) {
        // Hidden for a moment: hold (no count, no drop) until FREEZE_MS, then PAUSED above.
        skipped++;
        if (inAttempt()) why ??= gap <= TR.HOLD_GAP_MS ? 'holding the last value' : 'cycle frozen: tracking gap';
      } else {
        angleNow = toAngle(e);
        const hold = K.HOLD_FRAMES;
        if (inAttempt()) {
          if (sig.full) fullFrames++;
          frames++; if (sig.inferred || sig.view === 'back') wristless++;
          if (sig.swingX !== null) { swingMin = Math.min(swingMin, sig.swingX); swingMax = Math.max(swingMax, sig.swingX); }
          if (sig.nums.disp !== null) dispMax = Math.max(dispMax, sig.nums.disp);
          if (sig.nums.arm !== null) armMax = Math.max(armMax, sig.nums.arm);
          if (sig.nums.elbow !== null) elbowMin = Math.min(elbowMin, sig.nums.elbow);
        }
        const judge = (locked: boolean, how: string) => {
          rep = judgeAttempt(t, locked);
          event = rep ? `judged${how}: ${rep.valid ? 'counted' : 'not counted'}` : `silent: ${silentWhy}`;
        };
        switch (phase) {
          case 'waiting':
            if (readyHeld) { phase = 'up'; event = 'ready'; low = e; readyAxis = sig.nums.axis; }
            break;
          case 'up':
            low = Math.min(low, e);
            startRun = e >= K.START && (strict || e >= low + TR.NEXT_RISE) ? startRun + 1 : 0;
            if (startRun >= hold) { beginAttempt(e, t); event = 'attempt starts'; startRun = 0; }
            break;
          case 'goingDown':
          case 'bottom':
            peak = Math.max(peak, e); peakX = Math.max(peakX, xfNow ?? -Infinity);
            if (sig.full && phase === 'goingDown') { phase = 'bottom'; event = 'target reached'; }
            if (e <= peak - K.RETURN_DROP / 2) { phase = 'goingUp'; valley = e; event = 'returning'; }
            break;
          case 'goingUp': {
            valley = Math.min(valley, e);
            // Back up above the peak without a real return: still the same attempt (a wobble).
            if (peak - valley < K.RETURN_DROP && e > peak) { phase = sig.full || fullFrames >= K.FULL_FRAMES ? 'bottom' : 'goingDown'; peak = e; peakX = Math.max(peakX, xfNow ?? -Infinity); riseRun = 0; break; }
            if (strict) {
              // A clear rise again before reaching the start position: the next attempt has begun.
              if (peak - valley >= K.RETURN_DROP && e >= valley + (K.START - K.REST)) riseRun++; else riseRun = 0;
              // Back at the start position: progress back down (arms straight, or the body fully back down).
              lockedRun = e <= K.REST && (sig.lockout !== false || e <= K.LOCK_PROGRESS) ? lockedRun + 1 : 0;
              if (lockedRun >= hold) { judge(true, ''); phase = 'up'; peak = -Infinity; lockedRun = 0; low = e; readyAxis = sig.nums.axis ?? readyAxis; }
              else if (riseRun >= hold) { judge(false, ' (no full return)'); beginAttempt(e, t); readyAxis = sig.nums.axis ?? readyAxis; }
            } else {
              // Generous: back down to RETURN_FRAC of THIS cycle's peak ends it, whatever the arms do. A clear rise again
              // from a low point that went at least that far down already ended it at that point.
              lockedRun = e <= TR.RETURN_FRAC * peak ? lockedRun + 1 : 0;
              if (lockedRun >= hold) { judge(true, ''); phase = 'up'; peak = -Infinity; lockedRun = 0; low = e; readyAxis = sig.nums.axis ?? readyAxis; }
            }
            break;
          }
        }
      }
      const state: CycleState = rep ? ((rep as RepEvent).valid ? 'COUNTED' : 'NOT_COUNTED')
        : event?.startsWith('silent') || event?.startsWith('gate lost') || event?.startsWith('glitch') ? 'SILENT'
        : phase === 'waiting' ? 'NOT_READY' : phase === 'up' ? 'READY' : 'MOVING';
      if (event?.startsWith('silent')) why ??= event;
      // The decision log (every attempt's outcome, see Decision).
      const r = rep as RepEvent | null;
      if (r) decide(t, !r.valid ? 'not_counted' : r.reason ? 'partial' : 'counted', r.reason, r.angles.progress_peak ?? null);
      else if (event?.startsWith('silent')) decide(t, 'silent', silentWhy ?? event.slice(8), null);
      else if (event?.includes('dropped')) decide(t, 'dropped', why ?? event, null);
      const nb = sig.nums.base;
      trace.push({
        t: Math.round(t), state, phase, gate, progress: r3(x), full: sig.full, lockout: sig.lockout,
        disp: r3(sig.nums.disp), top: sig.nums.top, arm: r3(sig.nums.arm), nose: r3(sig.nums.nose), elbow: r1(sig.nums.elbow),
        base: nb ? [r3(nb[0])!, r3(nb[1])!] : null, axis: r1(sig.nums.axis), unit: r3(sig.nums.unit),
        view: sig.view, event,
        sess: session(), rest: r3(restNow), e: r3(e), peak: inAttempt() ? r3(peak) : null, rref: r3(rref),
        countAt: kind === 'pullup' ? r3(countAt()) : null, commitAt: inAttempt() && !strict ? r3(TR.RETURN_FRAC * peak) : null,
        L: r3(L), why,
        gateWhy: gate ? null : reasonNow, vis: r3(visNow), relaxed, light: light.backlit ? 'backlit' : light.dark ? 'dark' : null,
        drift: r3(driftNow), posture: sig.nums.posture ?? null, steadyMs: armSince === null || gate ? null : Math.round(t - armSince), manual,
        pitch: sensorPitch ?? sig.nums.pitch ?? null, pitchSrc: sensorPitch !== null ? 'sensor' : sig.nums.pitch != null ? 'body' : null,
        used: sig.nums.used ?? null, head: r3(sig.nums.head), widthChange: r3(sig.nums.widthChange),
        swapped: chir.lastSwapped.length ? chir.lastSwapped.join(',') : null,
      });
      if (trace.length > K.TRACE_FRAMES) trace.shift();
      return rep;
    },
  };
}

export type CycleCounter = ReturnType<typeof createCycleCounter>;
