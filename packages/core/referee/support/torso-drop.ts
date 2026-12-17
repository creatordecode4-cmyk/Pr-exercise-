// Lunges with the phone CLOSE (0.5-1.5 m). Real feedback: "phone in front, feet out of the picture, lunge counting
// still makes mistakes". The lunge model (lunge.ts) measures hip height above the FEET; with the feet cut off it fell
// back to the hips alone, scaled by a guessed leg length. This counter needs only the shoulders and the hips:
//
//   L       = median shoulder-mid to hip-mid length over ~1 s standing still (the "armed dwell"), picture units
//   signal  = how far the hips and the shoulders came down along the standing torso axis, per L (mean of the two),
//             through its own COUNTING filter (1 Euro, low cutoff; the drawn skeleton never goes through it)
//   cycle   = enter at ENTER, peak confirmed after a fall, committed when back RETURN of the peak; judged on the peak
//             (absolute floor and against the first reps), lunge vs squat from the knees when seen, torso growth
//             (walked toward the phone), MIN_REP_MS, echo dips after a commit ignored. No bottom timeout.
//
// It is APPROXIMATE: counted by body position, not by the feet. Every count it makes says so (count tier
// "approximate"). Thresholds: config.ts SUPPORT.TORSO_DROP, UNTESTED starting values, synthetic data only.
import { dist } from '../geometry.ts';
import type { Decision, Frame, Phase, PoseView, RepEvent, Vec } from '../types.ts';
import { SUPPORT } from './config.ts';

const C = () => SUPPORT.TORSO_DROP;
/** Window for the stillness speed, ms. */
const SPEED_MS = 250;

/** Counted, with this note: the depth came from the shoulders and hips (feet out of the picture). */
export const LUNGE_APPROX_TIP = 'Counted by body position (approximate): feet out of view';
/** Counted, with this note: knees out of view too, so lunge vs squat was not checked. */
export const LUNGE_TYPE_UNVERIFIED = 'Counted by body position (approximate): knees out of view, lunge type not checked';
/** Not counted: the hips came down only a little. */
export const LUNGE_DROP_SHALLOW = 'Not deep enough: lower your back knee toward the floor';
/** Not counted: much shallower than this set's first reps. */
export const LUNGE_DROP_SHALLOWER = 'Much shallower than your first reps: go as low as before';
/** Not counted (strict) / note (lenient): both knees bent the same way. */
export const LUNGE_SQUAT_LIKE = 'That looked like a squat: step one foot back and bend both knees';
/** Not counted: the torso got much bigger in the picture during the rep (walked toward the phone). */
export const LUNGE_MOVED_CLOSER = 'You moved toward the phone: lunge on the spot, phone about 1 to 1.5 m away';
/** Counted with this tip: deep enough to count, not a full lunge. */
export const LUNGE_DROP_PARTIAL = 'Partial lunge (counted, approximate): bring your back knee lower';

type V2 = [number, number];
const mid = (a: Vec | null, b: Vec | null): V2 | null => (a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a ? [a[0], a[1]] : b ? [b[0], b[1]] : null);
const median = (xs: readonly number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const dot2 = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];
const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

/** Front / oblique / side from shoulder width per torso length (spec 16). null = shoulders not both seen. */
export type WidthView = 'front' | 'oblique' | 'side';
export function viewFromWidth(widthPerL: number | null): WidthView | null {
  if (widthPerL === null || !Number.isFinite(widthPerL)) return null;
  return widthPerL >= C().VIEW_FRONT ? 'front' : widthPerL >= C().VIEW_OBLIQUE ? 'oblique' : 'side';
}

/** 1 Euro on one number with a guard for non-increasing timestamps (the frame is ignored) and a reset after a gap. */
export function countingFilter(minCut: number = C().COUNT_MIN_CUT, beta: number = C().COUNT_BETA, gapMs: number = C().GAP_MS) {
  let x: number | null = null, dx = 0, last = -Infinity;
  const alpha = (cut: number, dt: number) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
  return {
    push(v: number, t: number): number {
      if (x !== null && t <= last) return x; // same or older timestamp: never divide by zero, never go back
      if (x === null || t - last > gapMs) { x = v; dx = 0; last = t; return v; }
      const dt = (t - last) / 1000;
      last = t;
      dx += alpha(1, dt) * ((v - x) / dt - dx);
      x += alpha(minCut + beta * Math.abs(dx), dt) * (v - x);
      return x;
    },
    reset() { x = null; dx = 0; last = -Infinity; },
  };
}

/** One frame of the torso signal. */
export type TorsoReading = {
  /** Drop per L, counting-filtered (null before the standing dwell, or shoulders / hips not seen). */
  drop: number | null;
  /** Unfiltered drop per L. */
  raw: number | null;
  /** Torso length now / L. */
  growth: number | null;
  /** Knee height difference left vs right, per L (null = a knee not seen). */
  asym: number | null;
  /** The leg whose knee is higher (the front leg of a lunge), when both knees are seen. */
  lead: 'left' | 'right' | null;
  view: WidthView | null;
  ankleSeen: boolean;
};

type Base = { L: number; axis: V2; hip: number; sh: number; hipX: number; pitch: number | null };

/**
 * The torso signal (spec 13). push() once per frame. `ready` once a standing dwell has set L. The standing height is
 * refreshed by a new still dwell only while `idle()` says no attempt is running and the drop is under FREEZE.
 */
export function createTorsoSignal(idle: () => boolean = () => true, sensorPitch: () => number | null = () => null) {
  const f = countingFilter();
  let base: Base | null = null;
  let still: { t: number; L: number; axis: V2; hip: V2; sh: V2; pitch: number | null }[] = [];
  let ankles: boolean[] = [];
  let hist: { t: number; p: V2 }[] = [];
  let lastDrop: number | null = null;
  let feetShare: number | null = null;

  const push = (p: PoseView, t: number): TorsoReading => {
    const c = C();
    const hip = mid(p.get('left_hip'), p.get('right_hip')), sh = mid(p.get('left_shoulder'), p.get('right_shoulder'));
    const ankleSeen = !!(p.get('left_ankle') || p.get('right_ankle'));
    const empty: TorsoReading = { drop: null, raw: null, growth: null, asym: null, lead: null, view: null, ankleSeen };
    if (!hip || !sh) { hist = []; return empty; }
    const L = Math.hypot(hip[0] - sh[0], hip[1] - sh[1]);
    if (L < 1e-4) return empty;
    const axis: V2 = [(hip[0] - sh[0]) / L, (hip[1] - sh[1]) / L];
    // Still = the hip centre moving under STILL_L_PER_S torso lengths a second, measured over ~SPEED_MS (frame to
    // frame, detector jitter alone looks like movement).
    if (!hist.length || t > hist[hist.length - 1].t) hist.push({ t, p: hip });
    while (hist.length > 2 && t - hist[1].t >= SPEED_MS) hist.shift();
    const h0 = hist[0];
    const speed = t - h0.t >= SPEED_MS / 2 ? Math.hypot(hip[0] - h0.p[0], hip[1] - h0.p[1]) / L / ((t - h0.t) / 1000) : Infinity;
    const quiet = idle() && (lastDrop === null || Math.abs(lastDrop) < c.FREEZE);
    if (speed < c.STILL_L_PER_S && quiet) {
      still.push({ t, L, axis, hip, sh, pitch: bodyPitch(p) });
      ankles.push(ankleSeen);
      if (still.length && t - still[0].t >= c.DWELL_MS) {
        const ax = [median(still.map((s) => s.axis[0])), median(still.map((s) => s.axis[1]))];
        const n = Math.hypot(ax[0], ax[1]) || 1;
        const a: V2 = [ax[0] / n, ax[1] / n];
        const pitches = still.map((s) => s.pitch).filter((v): v is number => v !== null);
        base = {
          L: median(still.map((s) => s.L)), axis: a, hip: median(still.map((s) => dot2(s.hip, a))), sh: median(still.map((s) => dot2(s.sh, a))),
          hipX: median(still.map((s) => s.hip[0])), pitch: pitches.length >= still.length / 2 ? median(pitches) : null,
        };
        feetShare = ankles.filter(Boolean).length / ankles.length;
        // Keep the last half second so the next refresh needs another full dwell of stillness but not from zero.
        still = still.filter((s) => t - s.t < c.DWELL_MS / 2);
        ankles = ankles.slice(-still.length);
      }
    } else if (speed >= c.STILL_L_PER_S || !quiet) { still = []; ankles = []; }
    if (!base) return { ...empty, growth: null };
    // Perspective: walking toward / away from the phone scales the whole body about the horizon line (the picture row
    // at camera height), so a low phone sees a step back as the hips "dropping". The expected place of each point for
    // the scale s = L / L0 is taken out; what is left is the real drop, per torso length now.
    const sc = L / base.L;
    const pitch = sensorPitch() ?? base.pitch ?? 0;
    const hz = c.PERSPECTIVE ? dot2([base.hipX, 0.5 + c.FOCAL * Math.tan((pitch * Math.PI) / 180)], base.axis) : null;
    const exp = (b0: number) => (hz === null ? b0 : hz + sc * (b0 - hz));
    const Ln = c.PERSPECTIVE ? L : base.L;
    const hd = (dot2(hip, base.axis) - exp(base.hip)) / Ln, sd = (dot2(sh, base.axis) - exp(base.sh)) / Ln;
    const raw = (hd + sd) / 2;
    const drop = f.push(raw, t);
    lastDrop = drop;
    // Knees: how far below the hip along the torso axis, per L (spec 15).
    const kd = (s: 'left' | 'right') => {
      const k = p.get(`${s}_knee`), h = p.get(`${s}_hip`);
      return k && h ? (dot2([k[0], k[1]], base!.axis) - dot2([h[0], h[1]], base!.axis)) / base!.L : null;
    };
    const kl = kd('left'), kr = kd('right');
    const ls = p.get('left_shoulder'), rs = p.get('right_shoulder');
    return {
      drop, raw, growth: L / base.L,
      asym: kl !== null && kr !== null ? Math.abs(kl - kr) : null,
      lead: kl !== null && kr !== null ? (kl < kr ? 'left' : 'right') : null,
      view: viewFromWidth(ls && rs ? dist(ls, rs) / L : null),
      ankleSeen,
    };
  };
  return {
    push,
    get ready() { return base !== null; },
    get L() { return base?.L ?? null; },
    /** Camera pitch used (degrees up): the sensor, else the standing torso in 3D, else 0 (level). */
    get pitch() { return sensorPitch() ?? base?.pitch ?? null; },
    /** Share of the last standing dwell's frames with an ankle seen (null before the first dwell). */
    get feetShare() { return feetShare; },
    reset() { f.reset(); base = null; still = []; ankles = []; hist = []; lastDrop = null; feetShare = null; },
    /** Filter and stillness history only; L and the standing height are kept. */
    restart() { f.reset(); still = []; ankles = []; hist = []; lastDrop = null; },
  };
}

/**
 * Camera pitch (degrees up from level) from a standing torso in 3D world points (camera axes: y down, z away): the
 * torso is about vertical, so it leans in the camera's axes by the pitch. null without world points.
 */
export function bodyPitch(p: PoseView): number | null {
  const m3 = (a: Vec | null, b: Vec | null) => (a && b ? [0, 1, 2].map((i) => ((a[i] ?? 0) + (b[i] ?? 0)) / 2) : null);
  const wh = m3(p.world('left_hip'), p.world('right_hip')), ws = m3(p.world('left_shoulder'), p.world('right_shoulder'));
  if (!wh || !ws) return null;
  const v = [wh[0] - ws[0], wh[1] - ws[1], wh[2] - ws[2]];
  return (Math.atan2(-v[2], Math.hypot(v[0], v[1])) * 180) / Math.PI;
}

type Deps = { MIN_REP_MS: number; TOO_FAST: string };

/**
 * Rep counter on the torso signal (spec 14, 15). Same surface as the engine's counters (RepCounter), so the session
 * treats it like any other. Count tier "approximate": every counted rep carries a tip saying so.
 */
export function createTorsoDropCounter(deps: Deps, view: (f: Frame) => PoseView, strict = C().SQUAT_STRICT) {
  type St = 'idle' | 'down' | 'up';
  let st: St = 'idle';
  let sensorPitch: number | null = null;
  let rearmed = true;
  const sig = createTorsoSignal(() => st === 'idle', () => sensorPitch);
  let repNo = 0, skipped = 0, lastT = 0;
  let peak = 0, peakT = 0, startT = 0, maxGrowth = 1, asymAtDepth: number | null = null, kneesSeen = false, leadNow: 'left' | 'right' | null = null;
  let lastCommitT = -Infinity, lastPeak = 0, lastEndT: number | null = null, prevLead: 'left' | 'right' | null = null;
  let echoCandidate = false;
  const firstPeaks: number[] = [];
  let reading: TorsoReading | null = null;
  const log: Decision[] = [];
  const note = (t: number, kind: Decision['kind'], reason: string | null, need: string | null = null) => {
    log.push({ at_ms: t, kind, reason, excursion: round(peak, 3), need, leg: leadNow });
    if (log.length > 400) log.shift();
  };

  const startAttempt = (d: number, t: number) => {
    st = 'down'; peak = d; peakT = t; startT = t; maxGrowth = 1; asymAtDepth = null; kneesSeen = false; leadNow = null;
    echoCandidate = t - lastCommitT < C().ECHO_MS;
  };

  const commit = (t: number): RepEvent | null => {
    const c = C();
    st = 'idle';
    lastCommitT = t;
    rearmed = false;
    const prev = lastPeak;
    // An echo: a small dip right after the last rep (stepping the foot back in, a bounce). Ignored, never a rep.
    if (echoCandidate && prev > 0 && peak < c.ECHO_REL * prev) { note(t, 'silent', `echo dip ${round(peak)} L after the last rep (under ${c.ECHO_REL} x ${round(prev)} L)`); return null; }
    lastPeak = peak;
    const ref = firstPeaks.length ? median(firstPeaks) : null;
    let reason: string | null = null, valid = true;
    let need: string | null = null;
    // Under the floor: a dip, not an attempt (no "not counted" line for it).
    if (peak < c.MIN_PEAK) { note(t, 'silent', `below the attempt threshold: ${round(peak)} L, needs ${c.MIN_PEAK} L`); return null; }
    if (!kneesSeen && peak < c.MIN_PEAK_NO_KNEES) { valid = false; reason = LUNGE_DROP_SHALLOW; need = `peak ${c.MIN_PEAK_NO_KNEES} L with the knees out of view`; }
    else if (ref !== null && peak < c.REL_PEAK * ref) { valid = false; reason = LUNGE_DROP_SHALLOWER; need = `${c.REL_PEAK} x first reps' ${round(ref)} L`; }
    else if (maxGrowth - 1 > c.MAX_L_GROWTH) { valid = false; reason = LUNGE_MOVED_CLOSER; need = `torso growth under ${c.MAX_L_GROWTH * 100}%`; }
    else if (kneesSeen && asymAtDepth !== null && asymAtDepth < c.ASYM_SQUAT) {
      if (strict) { valid = false; reason = LUNGE_SQUAT_LIKE; need = `knee difference ${c.ASYM_LUNGE} L (got ${round(asymAtDepth)})`; }
      else reason = LUNGE_SQUAT_LIKE;
    }
    const fast = lastEndT !== null && t - lastEndT < deps.MIN_REP_MS;
    lastEndT = t;
    if (valid && fast) { valid = false; reason = deps.TOO_FAST; need = `${deps.MIN_REP_MS} ms between reps`; }
    if (valid && reason === null) reason = !kneesSeen ? LUNGE_TYPE_UNVERIFIED : peak < c.FULL_PEAK ? LUNGE_DROP_PARTIAL : LUNGE_APPROX_TIP;
    if (valid && firstPeaks.length < c.REL_REPS) firstPeaks.push(peak);
    if (leadNow) prevLead = leadNow;
    repNo++;
    note(t, valid ? (reason === LUNGE_DROP_PARTIAL ? 'partial' : 'counted') : 'not_counted', reason, need);
    return {
      rep_no: repNo, valid, reason,
      form_score: valid ? round(Math.min(1, peak / c.FULL_PEAK), 2) : 0,
      angles: { drop_peak: round(peak), torso_growth: round(maxGrowth - 1), ...(asymAtDepth !== null ? { knee_asym: round(asymAtDepth) } : {}) },
    };
  };

  return {
    get phase(): Phase { return !sig.ready ? 'waiting' : st === 'idle' ? 'up' : st === 'down' ? 'goingDown' : 'goingUp'; },
    get count() { return repNo; },
    get skipped() { return skipped; },
    /** The counting signal (drop per L), not an angle: the debug view shows it as such. */
    get angle() { return reading?.drop ?? null; },
    inferred: true,
    get view() { const v = reading?.view; return v === 'side' ? 'side' as const : v ? 'front' as const : null; },
    source: 'hips' as const,
    tip: null,
    gate: null,
    rangeBased: true,
    rangeLabel: 'Counted by body position (approximate)',
    gateReason: null,
    manualOffered: false,
    armNow() { /* no gate */ },
    setCameraPitch(deg: number | null) { sensorPitch = deg === null || !Number.isFinite(deg) ? null : deg; },
    setLight() { /* not used */ },
    trace: null,
    cues: [],
    get debug(): Record<string, number | string | boolean | null> {
      return {
        counter: 'torso_drop', drop_L: reading?.drop != null ? round(reading.drop) : null, torso_L: sig.L !== null ? round(sig.L) : null,
        state: st, peak_L: st !== 'idle' ? round(peak) : null, knee_asym: reading?.asym != null ? round(reading.asym) : null,
        width_view: reading?.view ?? null, pitch_deg: sig.pitch !== null ? Math.round(sig.pitch) : null, growth: reading?.growth != null ? round(reading.growth) : null,
      };
    },
    get armed() { return sig.ready; },
    get decisions() { return log; },
    get feetShare() { return sig.feetShare; },
    get signalReady() { return sig.ready; },
    measureOf() { return null; },
    reset() {
      if (st !== 'idle') note(lastT, 'dropped', 'out of position: the attempt in progress was dropped');
      // The standing length and height are kept (a short loss must not need a new 1 s still dwell); only the
      // attempt and the filter start over.
      st = 'idle'; peak = 0; rearmed = true; sig.restart();
    },
    push(frame: Frame): RepEvent | null {
      const c = C();
      const r = sig.push(view(frame), frame.t);
      reading = r;
      const d = r.drop;
      if (d === null) { skipped++; return null; }
      lastT = frame.t;
      if (st !== 'idle') {
        if (r.growth !== null) maxGrowth = Math.max(maxGrowth, r.growth);
        if (d >= 0.6 * peak && r.asym !== null) { kneesSeen = true; asymAtDepth = Math.max(asymAtDepth ?? 0, r.asym); leadNow = r.lead ?? leadNow; }
      }
      switch (st) {
        case 'idle':
          // Re-armed once the drop came back near standing (a step back held after the lunge is not a new attempt).
          if (!rearmed && d < Math.max(c.ENTER, c.REARM * lastPeak)) rearmed = true;
          if (rearmed && d > c.ENTER && frame.t - lastCommitT >= c.REFRACTORY_MS) startAttempt(d, frame.t);
          return null;
        case 'down':
          if (d > peak) { peak = d; peakT = frame.t; }
          else if (peak - d >= Math.max(c.CONFIRM_ABS, c.CONFIRM_REL * peak)) st = 'up';
          return null;
        case 'up': {
          if (d > peak) { peak = d; peakT = frame.t; st = 'down'; return null; } // went deeper again: same attempt
          const back = prevLead && leadNow && prevLead !== leadNow ? c.RETURN_FLIP : c.RETURN;
          if (d <= peak * (1 - back) || d < c.ENTER / 2) return commit(frame.t);
          return null;
        }
      }
    },
    /** For the debug view and tests: the attempt start / peak time. */
    get attempt() { return st === 'idle' ? null : { startT, peakT, peak }; },
  };
}

type Counter = {
  readonly count: number; readonly decisions: readonly Decision[];
  push(f: Frame): RepEvent | null; reset(): void;
};

/**
 * Lunges: the usual counter (feet seen) or the torso-drop counter (feet not seen), chosen ONCE per set when the torso
 * signal finishes its first standing dwell: an ankle seen in at least FEET_SEEN_SHARE of those frames = feet mode.
 * Until then only the usual counter can count; after the choice only the chosen one is fed, so a rep can never be
 * counted by both. Rep numbers continue across the switch.
 */
export function chooseLungeCounter<A extends Counter>(feet: A, torso: ReturnType<typeof createTorsoDropCounter>): A & { readonly mode: 'undecided' | 'feet' | 'torso' } {
  let mode: 'undecided' | 'feet' | 'torso' = 'undecided';
  let offset = 0;
  const active = () => (mode === 'torso' ? torso : feet) as unknown as Record<string, unknown>;
  const out = {
    get mode() { return mode; },
    get count() { return feet.count + torso.count; },
    get decisions() { return mode === 'torso' ? [...feet.decisions, ...torso.decisions] : feet.decisions; },
    get debug() { return { ...(active().debug as object), lunge_mode: mode }; },
    setCameraPitch(deg: number | null) { torso.setCameraPitch(deg); },
    reset() { if (mode !== 'torso') feet.reset(); if (mode !== 'feet') torso.reset(); },
    push(f: Frame): RepEvent | null {
      if (mode !== 'feet') {
        const ev = torso.push(f);
        if (mode === 'undecided' && torso.signalReady) {
          mode = (torso.feetShare ?? 1) >= C().FEET_SEEN_SHARE ? 'feet' : 'torso';
          offset = feet.count;
        }
        if (mode === 'torso') return ev ? { ...ev, rep_no: ev.rep_no + offset } : null;
      }
      return feet.push(f);
    },
  };
  // Every other property (phase, angle, armed, view, source, tip, ...) comes from the active counter.
  return new Proxy(out, {
    // `'phase' in counter` (the session asks like that) must see the active counter's properties too.
    has(target, key) { return key in target || key in active(); },
    get(target, key) {
      if (key in target) return (target as Record<string | symbol, unknown>)[key];
      const v = active()[key as string];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(mode === 'torso' ? torso : feet) : v;
    },
  }) as unknown as A & { readonly mode: 'undecided' | 'feet' | 'torso' };
}
