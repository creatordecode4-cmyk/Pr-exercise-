import { movingAverage, oneEuro, poseView } from './geometry.ts';
import { trustedView } from './support/body.ts';
import { SUPPORT } from './support/config.ts';
import { chooseLungeCounter, createTorsoDropCounter } from './support/torso-drop.ts';
import { createCycleCounter, type CycleCues, type GateReason, type LightFlags, type TraceRow } from './support/cycle.ts';
import type { AngleSource, BodyView, Decision, Fault, Frame, Exercise, HoldExercise, Measure, Phase, PoseView, RepEvent, RepExercise, SupportSpec } from './types.ts';

/** Options for a counter or session. */
export type JudgeOptions = {
  /**
   * Judge from any camera angle (front or side) where the exercise supports it (RepExercise.anyAngle): uses 3D world
   * landmarks when frames carry them. Off by default, so callers that don't ask keep the side-view rules.
   */
  anyAngle?: boolean;
  /**
   * Fair judging with hidden joints (loose clothes) plus the support / cheat checks, where the exercise declares
   * them (Exercise.support). Off by default: the phone app keeps the old rules.
   */
  support?: boolean;
  /**
   * Pull-ups and dips: end an attempt only back near the rest level with straight arms (the old rule). Default: config
   * SUPPORT.TRACK.RETURN_STRICT (off: an attempt ends at RETURN_FRAC of its own peak, so back-to-back reps count).
   */
  strictReturn?: boolean;
  /** Picture width / height (the session sets it): the cycle counter's picture-edge check. */
  aspect?: number;
};

/** The exercise's support spec when the caller asked for support checks and the exercise has one. */
export function supportOf(ex: Exercise, opts: JudgeOptions = {}): SupportSpec | null {
  return opts.support && ex.support ? ex.support : null;
}

/** The faults judged with these options: the support spec's own when support checks are on and it has them. */
export function faultsOf(ex: Exercise, opts: JudgeOptions = {}): readonly Fault[] {
  return supportOf(ex, opts)?.faults ?? ex.faults;
}

/** The frame as the rules read it: with support checks, legs only count when seen clearly (support/body.ts). */
const viewFor = (frame: Frame, sup: SupportSpec | null): PoseView => (sup ? trustedView(poseView(frame), sup.inferable) : poseView(frame));

/**
 * With support checks, a fault only counts from values that held SUSTAIN_FRAMES frames in a row: of the last few
 * values, the least bad one is used. A single bad frame never fails a rep.
 */
function sustainer(f: Fault) {
  const buf: number[] = [];
  return (v: number | null): number | null => {
    if (v === null) { buf.length = 0; return null; }
    buf.push(v);
    if (buf.length > SUPPORT.SUSTAIN_FRAMES) buf.shift();
    return f.bad === 'above' ? Math.min(...buf) : Math.max(...buf);
  };
}

/** The exercise as judged with these options: the any-angle measures swapped in when asked for and supported. */
export function anyAngleActive(ex: Exercise, opts: JudgeOptions = {}): ex is RepExercise & { anyAngle: NonNullable<RepExercise['anyAngle']> } {
  return Boolean(opts.anyAngle && ex.kind === 'reps' && ex.anyAngle);
}

/** Frames averaged per measure. 5 frames = 250 ms at 20 fps: little lag, kills single-frame jitter. */
export const SMOOTHING_WINDOW = 5;
/** Each fault in the warning zone costs up to this much form score; a failed one costs exactly this. */
const FAULT_PENALTY = 0.5;
/**
 * The server counts at most one rep per 0.8 s (finish_session, min_rep_seconds). A rep that ends sooner than this
 * after the previous one (or after its own start) is flagged here too, so the screen says why it didn't count.
 */
export const MIN_REP_MS = 800;
/**
 * A rep's OWN length (left the top -> back at the top) below this is a bounce, not a rep: not counted, even the
 * first rep of a set (the gap rule above has nothing to compare the first rep with). Measured on the phone counter:
 * a 0.6 s bounce takes 370-400 ms here, a 0.9 s legal rep 570-600 ms, a 1.0 s rep about 630 ms.
 * Only ever an extra reason to not count; it never makes a rep count.
 */
export const MIN_OWN_REP_MS = 500;
export const TOO_FAST = 'Too fast: take at least a second for each rep';

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

type Verdict = { failed: boolean; penalty: number };

/** How bad one judged value is: 0 penalty below warn, linear to FAULT_PENALTY at fail, failed past fail. */
export function judge(f: Fault, v: number): Verdict {
  const sign = f.bad === 'above' ? 1 : -1;
  const over = sign * (v - f.warn); // > 0 = into the warning zone
  const span = sign * (f.fail - f.warn); // distance warn -> fail, > 0
  if (over <= 0) return { failed: false, penalty: 0 };
  if (over >= span) return { failed: true, penalty: FAULT_PENALTY };
  return { failed: false, penalty: (FAULT_PENALTY * over) / span };
}

/** Turns judged faults into valid / reason / form score. Failures beat warnings; worst warning wins. */
function verdict(faults: readonly Fault[], values: (number | null)[], extraFailure: string | null) {
  let score = 1;
  const failures: string[] = extraFailure ? [extraFailure] : [];
  let warning: string | null = null;
  let worst = 0;
  for (let i = 0; i < faults.length; i++) {
    const v = values[i];
    if (v === null) continue;
    const j = judge(faults[i], v);
    score -= j.penalty;
    if (j.failed) faults[i].first ? failures.unshift(faults[i].message) : failures.push(faults[i].message);
    else if (j.penalty > worst) [warning, worst] = [faults[i].message, j.penalty];
  }
  return {
    valid: failures.length === 0,
    reason: failures[0] ?? warning,
    form_score: round(Math.max(0, Math.min(1, score)), 2),
  };
}

/**
 * Rep counter for movement exercises (push-up, squat).
 *
 * State machine on the smoothed primary angle, with hysteresis:
 *   waiting --(angle >= top)--> up                 never count from a mid-rep start
 *   up --(angle < start)--> goingDown               a rep attempt begins
 *   goingDown --(angle <= bottom)--> bottom
 *   goingDown --(angle > lowest + H)--> goingUp     turned early: a half rep, judged on depth
 *   bottom --(angle > bottom + H)--> goingUp
 *   goingUp --(angle >= top)--> up                  rep complete, locked out
 *   goingUp --(angle < highest - H)--> goingDown    went down again without lockout: rep flagged
 * H (hysteresis) means noise smaller than H degrees can never flip a phase.
 */
/** What a rep counter offers (the angle state machine below, or the pull-up / dip cycle counter). */
export type RepCounter = {
  readonly phase: Phase;
  readonly count: number;
  readonly skipped: number;
  readonly angle: number | null;
  readonly inferred: boolean;
  readonly view: BodyView | null;
  readonly source: AngleSource | null;
  /** Cycle counter only: what to do before attempts can start ("Get ready..."). null = nothing / no such counter. */
  readonly tip: string | null;
  /** Cycle counter only: its own position gate (hanging / supported). null = the counter has none. */
  readonly gate: boolean | null;
  /** Cycle counter only: pull-ups counted by the body's range (bar and wrists not seen). false otherwise. */
  readonly rangeBased: boolean;
  /** Words for the range label (cycle counters). */
  readonly rangeLabel?: string;
  /** Cycle counter only: why the gate is not armed yet (GateReason). null = armed / nothing seen / no such counter. */
  readonly gateReason: GateReason | null;
  /** Cycle counter only: offer the manual arm button ("I'm hanging, start counting"). */
  readonly manualOffered: boolean;
  /** Cycle counter only: the user pressed the manual arm (posture and steady time waived; walking checks kept). */
  armNow(): void;
  /** Cycle counter only: lighting from the web check (backlit / too dark). */
  setLight(l: LightFlags): void;
  /** Cycle counter only: phone tilt from the motion sensor, degrees up from level (null = none). Shown and logged only. */
  setCameraPitch?(deg: number | null): void;
  /** Cycle counter only: per-frame trace of the signals and the state (debug view, landmarks file). */
  readonly trace: TraceRow[] | null;
  /** Cycle counter only: per-rep cues for the landmarks file. */
  readonly cues: CycleCues[];
  /** Extra live numbers for the debug view. */
  readonly debug: Record<string, number | string | boolean | null>;
  /** A descent would be counted now (out of 'waiting'; the cycle counter: its gate armed and READY). */
  readonly armed: boolean;
  /**
   * Every attempt's outcome, newest last (capped), with `at_ms` = the frame time (the session turns it into ms since the
   * set's start). See Decision.
   */
  readonly decisions: readonly Decision[];
  measureOf(id: string): Measure | null;
  reset(): void;
  push(frame: Frame): RepEvent | null;
};

export function createRepCounter(ex: RepExercise, opts: JudgeOptions = {}): RepCounter {
  const sup = supportOf(ex, opts);
  // Pull-ups and dips (support checks on): one attempt per full cycle, see support/cycle.ts.
  if (sup?.cycle) return createCycleCounter(ex, sup.cycle(), { MIN_REP_MS, TOO_FAST }, (f) => viewFor(f, sup), { strict: opts.strictReturn, aspect: opts.aspect });
  // Lunges with the feet out of the picture (phone close): the torso-drop counter, chosen once per set.
  if (sup?.torsoDrop) return chooseLungeCounter(createAngleCounter(ex, opts), createTorsoDropCounter({ MIN_REP_MS, TOO_FAST }, (f) => viewFor(f, sup)));
  return createAngleCounter(ex, opts);
}

/** The angle state machine (push-ups, squats, lunges with the feet seen). */
function createAngleCounter(ex: RepExercise, opts: JudgeOptions): RepCounter {
  const sup = supportOf(ex, opts);
  const { top, start, bottom, hysteresis: H } = ex.primary;
  // Web (support checks asked for): a rep also ends relative to its own peak, and the counter arms a little below the
  // lockout angle (config SUPPORT.REP). The phone app keeps the old fixed levels.
  const gen = opts.support === true;
  const R = SUPPORT.REP;
  const armAt = gen ? Math.max(start + H / 2, top - R.ARM_SLACK_DEG) : top;
  const any = anyAngleActive(ex, opts) ? ex.anyAngle! : null;
  const faults = faultsOf(ex, opts);
  const minAttempt = sup?.minAttemptMs ?? SUPPORT.MIN_ATTEMPT_MS;
  const made = sup?.measures?.() ?? {};
  const measure = made.primary ?? any?.track() ?? ex.primary.track?.() ?? ex.primary.measure;
  const faultMeasures: Measure[] = faults.map((f) => made.faults?.[f.id] ?? any?.faults[f.id] ?? f.measure);
  const sustain = faults.map((f) => (sup && !f.fromPrimary ? sustainer(f) : (v: number | null) => v));
  // One-euro instead of a moving average: steadier when still, less lag at the bottom of a fast rep.
  const smoothPrimary = oneEuro();
  const smoothFaults = faults.map(() => movingAverage(SMOOTHING_WINDOW));

  let phase: Phase = 'waiting';
  let repNo = 0;
  let low = Infinity; // lowest primary angle this rep
  let high = -Infinity; // highest primary angle since turning up
  let stats: (number | null)[] = [];
  let skipped = 0;
  let angleNow: number | null = null;
  let lastEndT: number | null = null; // when the previous rep ended
  let topA = -Infinity; // highest angle at the top before this attempt (support: an attempt needs MIN_RANGE_DEG)
  let attemptT = 0; // when the current attempt left the top
  let lastT = 0; // the last frame with an angle
  let atTopT = 0; // web: the last frame still at the top (within H of it): an attempt is timed from here
  /** Support checks: a dip of less than MIN_RANGE_DEG from the top is not an attempt (no "not counted" for it). */
  const shallow = () => sup !== null && topA - low < SUPPORT.POSITION.MIN_RANGE_DEG;
  // goingUp: when the angle last rose by more than H/2 (a stall = the top of a soft rep).
  let stallA = -Infinity, stallT = 0;
  const log: Decision[] = [];
  const note = (t: number, kind: Decision['kind'], reason: string | null, need: string | null = null) => {
    const leg = 'lead' in measure ? (measure as { lead: 'left' | 'right' | null }).lead : undefined;
    log.push({ at_ms: t, kind, reason, excursion: Number.isFinite(low) && Number.isFinite(topA) ? round(topA - low) : null, need, ...(leg !== undefined ? { leg } : {}) });
    if (log.length > 400) log.shift();
  };
  /** Back up by RETURN_FRAC of this rep's own excursion and at least at the attempt's start angle. */
  const returned = () => gen && Number.isFinite(high) && high >= start && high - low >= R.RETURN_FRAC * (topA - low);
  /** Why an attempt that just ended is ignored silently, or null when it is judged. */
  const silentWhy = (t: number): string | null =>
    shallow() ? `below the attempt threshold: ${round(topA - low)}° from the top, needs ${SUPPORT.POSITION.MIN_RANGE_DEG}°`
      : sup !== null && t - attemptT < minAttempt ? `too short to be a rep: ${Math.round(t - attemptT)} ms, needs ${minAttempt} ms` : null;

  const begin = (a: number) => {
    low = a;
    high = -Infinity;
    stats = faults.map(() => null);
  };

  const finish = (lockedOut: boolean, t: number): RepEvent => {
    repNo++;
    // Same rule as the server: time since the previous rep ended (the server times the first rep from the set's start,
    // so the gap rule never fails the first rep here)...
    // ...and a bounce: the rep itself, timed from leaving the top, is shorter than any human rep. Every rep, the first too.
    const ownFast = t - attemptT < MIN_OWN_REP_MS;
    const fast = (lastEndT !== null && t - lastEndT < MIN_REP_MS) || ownFast;
    lastEndT = t;
    // Web: a rep that came back most of the way (RETURN_FRAC) but not to the lockout angle counts with a tip.
    const soft = !lockedOut && gen && R.PARTIAL === 'tip';
    let judged = verdict(faults, stats, lockedOut || soft ? null : ex.primary.lockoutMessage);
    if (soft && judged.valid) judged = { ...judged, reason: judged.reason ?? ex.primary.lockoutMessage, form_score: round(Math.max(0, judged.form_score - R.PARTIAL_PENALTY), 2) };
    // A form failure is the more useful reason; "too fast" only when that is the one thing wrong.
    const v = fast && judged.valid ? { ...judged, valid: false, reason: TOO_FAST } : judged;
    note(t, !v.valid ? 'not_counted' : v.reason ? 'partial' : 'counted', v.reason,
      ownFast ? `${MIN_OWN_REP_MS} ms for the rep itself (this one: ${Math.round(t - attemptT)} ms)` : fast ? `${MIN_REP_MS} ms between reps` : !lockedOut ? `lockout ${top}°, back ${Math.round(R.RETURN_FRAC * 100)}% of its own range` : null);
    const angles: Record<string, number> = {
      [`${ex.primary.name}_min`]: round(low),
      [`${ex.primary.name}_top`]: round(high),
    };
    faults.forEach((f, i) => {
      const s = stats[i];
      if (s !== null) angles[f.id] = round(s, Math.abs(s) < 5 ? 3 : 1); // ratios: 3 decimals, degrees: 1
    });
    return { rep_no: repNo, ...v, angles };
  };

  return {
    get phase() { return phase; },
    get count() { return repNo; },
    /** Frames ignored because key joints were not visible. */
    get skipped() { return skipped; },
    /** Smoothed primary angle of the last frame where it could be read (debug view). */
    get angle() { return angleNow; },
    /** true when the last primary angle was worked out from other joints (e.g. a hidden elbow). */
    get inferred() { return 'inferred' in measure ? (measure as { inferred: boolean }).inferred : false; },
    /** Any-angle judging only: front or side view right now. */
    get view(): BodyView | null { return 'view' in measure ? (measure as { view: BodyView | null }).view : null; },
    /** Any-angle judging only: where the last primary angle came from. */
    get source(): AngleSource | null { return 'source' in measure ? (measure as { source: AngleSource | null }).source : null; },
    /** The measure this counter uses for a fault (the hidden-joint version with support checks). */
    measureOf(id: string): Measure | null { const i = faults.findIndex((f) => f.id === id); return i < 0 ? null : faultMeasures[i]; },
    tip: null,
    gate: null,
    rangeBased: false,
    gateReason: null,
    manualOffered: false,
    armNow() { /* only the cycle counter has a gate to arm */ },
    setLight() { /* only the cycle counter uses the lighting */ },
    trace: null,
    cues: [],
    get debug(): Record<string, number | null> { return gen ? { arm_at: round(armAt), top_ref: Number.isFinite(topA) ? round(topA) : null, low: Number.isFinite(low) ? round(low) : null } : {}; },
    get armed() { return phase !== 'waiting'; },
    get decisions() { return log; },

    /** Forget the attempt in progress (posture lost, camera mode changed): back to waiting for the top. */
    reset() {
      if (phase === 'goingDown' || phase === 'bottom' || phase === 'goingUp') note(lastT, 'dropped', 'out of position: the attempt in progress was dropped');
      phase = 'waiting'; low = Infinity; high = -Infinity; topA = -Infinity;
      (measure as { reset?: () => void }).reset?.(); // e.g. the squat's standing baseline starts over
    },

    /** Feed one frame. Returns a judged rep when one completes, else null. */
    push(frame: Frame): RepEvent | null {
      const p = viewFor(frame, sup);
      const raw = measure(p);
      if (raw === null || Number.isNaN(raw)) {
        // Short dropouts just pause the state machine: the phase and the rep's lowest angle so far are kept.
        skipped++;
        return null;
      }
      const a = smoothPrimary(raw, frame.t);
      angleNow = a;
      lastT = frame.t;
      const values = faults.map((f, i) => {
        if (f.fromPrimary) return a;
        const v = faultMeasures[i](p);
        return sustain[i](v === null || Number.isNaN(v) ? null : smoothFaults[i](v));
      });

      // Track fault stats only while inside a rep.
      if (phase === 'goingDown' || phase === 'bottom' || phase === 'goingUp') {
        low = Math.min(low, a);
        if (phase === 'goingUp') high = Math.max(high, a);
        values.forEach((v, i) => {
          if (v === null) return;
          const cur = stats[i];
          const pick = faults[i].stat === 'min' ? Math.min : Math.max;
          stats[i] = cur === null ? v : pick(cur, v);
        });
      }

      switch (phase) {
        case 'waiting':
          if (a >= armAt) { phase = 'up'; topA = a; }
          return null;
        case 'up':
          topA = Math.max(topA, a);
          if (a >= topA - H) atTopT = frame.t;
          if (a < start) {
            begin(a);
            // Web: timed from leaving the top, not from passing the start angle (a quick real rep spends little time
            // below it, a low frame rate even less).
            attemptT = gen ? atTopT : frame.t;
            phase = 'goingDown';
          }
          return null;
        case 'goingDown':
          if (a <= bottom) phase = 'bottom';
          else if (a > low + H) { phase = 'goingUp'; stallA = a; stallT = frame.t; }
          return null;
        case 'bottom':
          if (a > bottom + H) { phase = 'goingUp'; stallA = a; stallT = frame.t; }
          return null;
        case 'goingUp':
          if (a >= top) {
            phase = 'up';
            // Support checks: a dip too small or too short (a tracking spike) is not an attempt.
            const quiet = silentWhy(frame.t);
            if (quiet) { note(frame.t, 'silent', quiet); topA = a; return null; }
            topA = a;
            return finish(true, frame.t);
          }
          if (a < high - H) {
            if (shallow()) { begin(a); phase = 'goingDown'; return null; }
            // Web: back up most of its own range, then down again = that rep ended at its peak (a soft lockout);
            // this descent is the next attempt, starting from that peak. Never merged into one.
            if (returned()) {
              const peakA = high;
              const quiet = silentWhy(frame.t);
              const rep = quiet ? null : finish(false, frame.t);
              if (quiet) note(frame.t, 'silent', quiet);
              topA = peakA; begin(a); attemptT = frame.t; phase = 'goingDown';
              return rep;
            }
            // Support checks: one physical push-up = one attempt. Going down again before reaching the top is the
            // same attempt (judged once, when back at the top), never a second "not counted".
            if (sup !== null || gen) { high = -Infinity; phase = 'goingDown'; return null; }
            const rep = finish(false, frame.t);
            begin(a);
            phase = 'goingDown';
            return rep;
          }
          // Web: stopped rising near its own top without reaching the lockout angle (the last rep of a set, or a pause
          // at a soft top): ends there after STALL_MS.
          if (gen) {
            if (a > stallA + H / 2) { stallA = a; stallT = frame.t; }
            else if (returned() && frame.t - stallT >= R.STALL_MS) {
              const peakA = high;
              const quiet = silentWhy(frame.t);
              const rep = quiet ? null : finish(false, frame.t);
              if (quiet) note(frame.t, 'silent', quiet);
              phase = 'up'; topA = peakA;
              return rep;
            }
          }
          return null;
      }
    },
  };
}

/** Hold counter (plank). See exercises/plank.ts for what a "rep" is. */
export function createHoldCounter(ex: HoldExercise, opts: JudgeOptions = {}) {
  const sup = supportOf(ex, opts);
  const made = sup?.measures?.() ?? {};
  const faultMeasures: Measure[] = ex.faults.map((f) => made.faults?.[f.id] ?? f.measure);
  const smooth = ex.faults.map(() => movingAverage(SMOOTHING_WINDOW));
  const unitMs = ex.secondsPerRep * 1000;
  /** Gaps longer than this (dropped frames, app in background) don't count as hold time. */
  const MAX_STEP_MS = 250;
  let lastT: number | null = null;
  let repNo = 0;
  let good = { ms: 0, penaltyMs: 0, warn: new Map<string, number>() };
  let bad = { ms: 0, why: new Map<string, number>() };

  const top = (m: Map<string, number>) => [...m.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;

  return {
    get count() { return repNo; },
    measureOf(id: string): Measure | null { const i = ex.faults.findIndex((f) => f.id === id); return i < 0 ? null : faultMeasures[i]; },
    push(frame: Frame): RepEvent | null {
      const dt = lastT === null ? 0 : Math.min(frame.t - lastT, MAX_STEP_MS);
      lastT = frame.t;
      const p = viewFor(frame, sup);
      const values = ex.faults.map((_f, i) => {
        const v = faultMeasures[i](p);
        return v === null || Number.isNaN(v) ? null : smooth[i](v);
      });
      if (values.some((v) => v === null) || dt <= 0) return null; // body not visible: no time accrues

      let penalty = 0;
      let failed: string | null = null;
      let warned: string | null = null;
      ex.faults.forEach((f, i) => {
        const j = judge(f, values[i] as number);
        penalty += j.penalty;
        if (j.failed) failed ??= f.message;
        else if (j.penalty > 0) warned ??= f.message;
      });

      if (failed) {
        bad.ms += dt;
        bad.why.set(failed, (bad.why.get(failed) ?? 0) + dt);
        if (bad.ms >= unitMs) {
          const rep: RepEvent = { rep_no: ++repNo, valid: false, reason: top(bad.why), form_score: 0, angles: {} };
          bad = { ms: 0, why: new Map() };
          return rep;
        }
        return null;
      }

      good.ms += dt;
      good.penaltyMs += Math.min(1, penalty) * dt;
      if (warned) good.warn.set(warned, (good.warn.get(warned) ?? 0) + dt);
      if (good.ms >= unitMs) {
        const avgPenalty = good.penaltyMs / good.ms;
        const rep: RepEvent = {
          rep_no: ++repNo,
          valid: true,
          // Only mention a warning that lasted a meaningful part of the hold.
          reason: (good.warn.size && Math.max(...good.warn.values()) > unitMs / 4) ? top(good.warn) : null,
          form_score: round(1 - avgPenalty, 2),
          angles: { hold_s: ex.secondsPerRep },
        };
        good = { ms: 0, penaltyMs: 0, warn: new Map() };
        return rep;
      }
      return null;
    },
  };
}

/** Runs a whole recorded set through the right counter. */
export function judgeSet(ex: RepExercise | HoldExercise, frames: readonly Frame[]): RepEvent[] {
  const counter = ex.kind === 'reps' ? createRepCounter(ex) : createHoldCounter(ex);
  const out: RepEvent[] = [];
  for (const f of frames) {
    const r = counter.push(f);
    if (r) out.push(r);
  }
  return out;
}
