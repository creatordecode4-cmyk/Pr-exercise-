// One live set: rep counter + anti-cheat + what the screen shows right now.
import { anyAngleActive, createHoldCounter, createRepCounter, judge, SMOOTHING_WINDOW, supportOf, type JudgeOptions } from './engine.ts';
import { FACING_LIMIT, facingRatio, movingAverage, poseView } from './geometry.ts';
import { createIntegrity, INTEGRITY_REASONS, type IntegrityEvent, type IntegrityFlags } from './integrity.ts';
import { trustedView } from './support/body.ts';
import { createSupportJudge, NOT_STANDING } from './support/judge.ts';
import { genuineFrame } from './support/visible.ts';
import { createPositionGate, inPushupPosition } from './support/position.ts';
import { CLOSE_TIP, createCloseCounter, looksClose, TOO_CLOSE } from './support/close.ts';
import { SUPPORT } from './support/config.ts';
import type { BodyView, Exercise, Frame, Joint, Phase, RepEvent, SidePart } from './types.ts';

export const FACING_WARNING = 'Turn sideways: the referee needs to see your side';

export type Live = {
  count: number;
  valid: number;
  /** Mean form score of counted reps, 0..100. null before the first rep. */
  formPct: number | null;
  phase: Phase | 'hold';
  /** One plain message, most important first: facing > camera problem > form fault. */
  banner: string | null;
  /** Parts to draw red. */
  badParts: SidePart[];
  facingCamera: boolean;
  lastRep: RepEvent | null;
  /**
   * Form light for the screen, from the live (posture) checks right now:
   * good = nothing wrong, warn = a fault in its warning zone, or the camera can't judge (facing it, body cut off),
   * bad = a fault past its fail limit (a rep done like this will not count).
   */
  level: FormLevel;
  /** Any-angle judging: front or side view right now (null otherwise, or until the body is seen). */
  view: BodyView | null;
  /** Support checks only: one calm tip (e.g. legs hidden by loose clothes). Never an error. */
  tip: string | null;
  /** Support checks only: 'close' = phone on the floor under the face, counted from face / shoulder size. */
  mode: 'normal' | 'close';
  /** Support checks with a posture gate: in a push-up position long enough for rep attempts to count. */
  inPosition: boolean | null;
  /** Numbers for the hidden debug view: primary angle, whether it was inferred, live fault values. */
  debug: Record<string, number | string | boolean | null>;
};

export type FormLevel = 'good' | 'warn' | 'bad';

export type SetResult = {
  reps: RepEvent[];
  flags: IntegrityFlags;
  /** Set-level warning (machine-like timing). Not tied to one rep. */
  warning: string | null;
};

export function createSession(ex: Exercise, aspect: number, opts: JudgeOptions = {}) {
  const counter = ex.kind === 'reps' ? createRepCounter(ex, opts) : createHoldCounter(ex, opts);
  const phaseNow = (): Phase | 'hold' => ('phase' in counter ? counter.phase as Phase : 'hold');
  // Any angle: the camera may face the person, so "turn sideways" is not a warning, the 3D fault measures are used,
  // and the anti-cheat watches the joints that stay in view from the front (the feet hide behind the body).
  const any = ex.kind === 'reps' && anyAngleActive(ex, opts) ? ex.anyAngle! : null;
  // Support checks: legs may be hidden (loose clothes), so the anti-cheat watches only the parts the count needs.
  const sup = supportOf(ex, opts);
  const supJudge = sup ? createSupportJudge(ex, sup) : null;
  const neededJoints = sup ? sup.needed.flatMap((part) => [`left_${part}`, `right_${part}`] as Joint[]) : null;
  const integrity = createIntegrity(neededJoints ? { ...ex, joints: neededJoints } : any ? { ...ex, joints: any.joints } : ex, aspect);
  // Phone close under the face: its own counter and its own frame check (only head and shoulders are in view).
  const repCounter = ex.kind === 'reps' ? (counter as ReturnType<typeof createRepCounter>) : null;
  const closeOk = sup?.close === true && ex.kind === 'reps';
  const closeIntegrity = closeOk ? createIntegrity({ ...ex, joints: ['left_eye', 'right_eye'] }, aspect) : null;
  let close: ReturnType<typeof createCloseCounter> | null = null;
  let closeRun = 0, normalRun = 0, closeSince = 0;
  const position = sup?.position ? createPositionGate() : null;
  const live = ex.faults.filter((f) => f.live);
  const liveMeasure = live.map((f) => counter.measureOf(f.id) ?? f.measure);
  const smoothLive = live.map(() => movingAverage(SMOOTHING_WINDOW));
  const smoothFacing = movingAverage(SMOOTHING_WINDOW * 2);

  const reps: RepEvent[] = [];
  const repMs: number[] = [];
  let repStart: number | null = null; // reps exercises: when the current attempt began
  let taint: IntegrityEvent | null = null; // a camera problem during the current rep
  /** Clean frames seen at the top since the last camera problem. A rep that starts right after a
   *  problem keeps the flag: the counter may have missed the real start while the body was hidden. */
  let cleanTop = 0;
  const CLEAN_TOP_FRAMES = 5;
  let state: Live = { count: 0, valid: 0, formPct: null, phase: 'waiting', banner: null, badParts: [], facingCamera: false, lastRep: null, level: 'good', view: null, tip: null, mode: 'normal', inPosition: null, debug: {} };

  let t0: number | null = null; // first frame of the set: rep times are measured from here
  const record = (judged: RepEvent, t: number, judgeSupport = true): RepEvent => {
    const rep = supJudge && judgeSupport ? supJudge.endRep(judged) : judged;
    // Numbered by the session: reps can come from the normal or the close-mode counter.
    const timed = { ...rep, rep_no: reps.length + 1, at_ms: Math.max(0, Math.round(t - (t0 ?? t))) };
    const out = taint ? { ...timed, valid: false, reason: INTEGRITY_REASONS[taint] } : timed;
    taint = null;
    reps.push(out);
    return out;
  };

  return {
    get live() { return state; },

    push(input: Frame): Live {
      t0 ??= input.t;
      // Support checks: only genuinely seen points (inside the picture, legs confident). Invented ones are missing.
      const frame = sup ? genuineFrame(input, aspect) : input;

      // Close mode: entered and left with hysteresis, so it doesn't flicker.
      if (closeOk) {
        const near = looksClose(frame);
        closeRun = near ? closeRun + 1 : 0;
        normalRun = near ? 0 : normalRun + 1;
        if (!close && closeRun >= SUPPORT.CLOSE.ENTER_FRAMES) {
          close = createCloseCounter(); closeSince = frame.t; taint = null;
          repCounter?.reset();
        } else if (close && normalRun >= SUPPORT.CLOSE.LEAVE_FRAMES) { close = null; taint = null; }
      }
      if (close) return pushClose(frame);

      const event = integrity.push(frame);
      if (event) taint = event;

      const before = phaseNow();
      const p = sup ? trustedView(poseView(frame), sup.inferable) : poseView(frame);
      // Posture gate: no rep attempts unless in a push-up position (held about a second). Lost = start over.
      let inPos: boolean | null = null;
      if (position && repCounter) {
        inPos = position.push(inPushupPosition(p, sup!.position!), frame.t);
        if (!inPos && repCounter.phase !== 'waiting') repCounter.reset();
      }
      const rep = inPos === false ? null : counter.push(frame);
      const after = phaseNow();
      const angleNow = 'angle' in counter && typeof counter.angle === 'number' ? counter.angle : null;
      // Before the rep is recorded, so this frame's evidence belongs to the rep that just ended.
      const supLive = inPos === false ? null : supJudge?.push(p, frame.t, after, angleNow) ?? null;

      if (event || integrity.troubled) cleanTop = 0;
      else if (after === 'up') cleanTop++;
      if (before === 'up' && after === 'goingDown') {
        repStart = frame.t;
        // a problem while resting at the top, with clean frames since, doesn't count against the next rep
        if (cleanTop >= CLEAN_TOP_FRAMES) taint = null;
      }
      let done: RepEvent | null = null;
      if (rep) {
        done = record(rep, frame.t);
        // only full reps (down and back to lockout) say anything about rhythm
        if (repStart !== null && after === 'up') repMs.push(frame.t - repStart);
        repStart = after === 'goingDown' ? frame.t : null;
      }

      const ratio = facingRatio(p);
      const facing = !any && ratio !== null && smoothFacing(ratio) >= FACING_LIMIT;
      const reps_ = ex.kind === 'reps' ? (counter as ReturnType<typeof createRepCounter>) : null;
      const view = reps_?.view ?? null;
      let failing = false;
      const debug: Live['debug'] = {
        phase: after,
        [ex.kind === 'reps' ? ex.primary.name : 'hold']: 'angle' in counter && typeof counter.angle === 'number' ? Math.round(counter.angle) : null,
        inferred: 'inferred' in counter ? Boolean(counter.inferred) : false,
        facing: ratio === null ? null : Math.round(ratio * 100) / 100,
        ...(any ? { view, source: reps_?.source ?? null } : {}),
        ...(supLive?.debug ?? {}),
      };
      // Not in push-up position (standing, walking in): form faults mean nothing yet, so say nothing about them.
      const active = inPos === false ? [] : live.filter((f, i) => {
        const v = liveMeasure[i](p);
        if (v === null || Number.isNaN(v)) { debug[f.id] = null; return false; }
        const sm = smoothLive[i](v);
        debug[f.id] = Math.round(sm * 1000) / 1000;
        const j = judge(f, sm);
        if (j.failed) failing = true;
        return j.penalty > 0;
      });
      const trouble = integrity.troubled;
      const camera = trouble ? INTEGRITY_REASONS[trouble] : null;
      const support = supLive?.banner ?? null;
      const cheating = support !== null && support !== NOT_STANDING;

      const valid = reps.filter((r) => r.valid);
      state = {
        count: reps.length,
        valid: valid.length,
        formPct: reps.length ? Math.round((reps.reduce((s, r) => s + r.form_score, 0) / reps.length) * 100) : null,
        phase: after,
        banner: facing ? FACING_WARNING : camera ?? support ?? active[0]?.message ?? null,
        badParts: [...new Set(active.flatMap((f) => f.parts))],
        facingCamera: facing,
        lastRep: done ?? state.lastRep,
        level: (failing || cheating) && !facing && !camera ? 'bad' : facing || camera || support || active.length ? 'warn' : 'good',
        view,
        tip: supLive?.tip ?? null,
        mode: 'normal',
        inPosition: inPos,
        debug: { ...debug, ...(position ? { position: inPos } : {}) },
      };
      return state;
    },

    /** Ends the set. Reps in progress are dropped (not judged). */
    finish(): SetResult {
      const identical = integrity.finishTiming(repMs);
      const flags = integrity.flags;
      if (closeIntegrity) {
        const c = closeIntegrity.flags;
        flags.out_of_frame += c.out_of_frame; flags.low_confidence += c.low_confidence; flags.pose_jump += c.pose_jump;
      }
      return { reps: [...reps], flags, warning: identical ? INTEGRITY_REASONS.identical_timing : null };
    },
  };

  /** One frame in close mode: face and shoulder size against the top baseline. No form faults (not visible). */
  function pushClose(frame: Frame): Live {
    const c = close!;
    const event = closeIntegrity!.push(frame);
    if (event) taint = event;
    const before = c.phase;
    const rep = c.push(frame);
    if (before === 'up' && c.phase === 'down') repStart = frame.t;
    let done: RepEvent | null = null;
    if (rep) {
      done = record(rep, frame.t, false);
      if (repStart !== null) repMs.push(frame.t - repStart);
      repStart = null;
    }
    const tooClose = !c.hasBaseline && frame.t - closeSince >= SUPPORT.CLOSE.BASELINE_TIMEOUT_MS;
    const trouble = closeIntegrity!.troubled;
    const banner = tooClose ? TOO_CLOSE : trouble ? INTEGRITY_REASONS[trouble] : null;
    const valid = reps.filter((r) => r.valid);
    state = {
      count: reps.length,
      valid: valid.length,
      formPct: reps.length ? Math.round((reps.reduce((s, r) => s + r.form_score, 0) / reps.length) * 100) : null,
      phase: c.phase === 'waiting' ? 'waiting' : c.phase === 'down' ? 'bottom' : 'up',
      banner,
      badParts: [],
      facingCamera: false,
      lastRep: done ?? state.lastRep,
      level: banner ? 'warn' : 'good',
      view: 'front',
      tip: CLOSE_TIP,
      mode: 'close',
      inPosition: null,
      debug: { mode: 'close', baseline: c.hasBaseline, size: c.ratio === null ? null : Math.round(c.ratio * 100) / 100, phase: c.phase },
    };
    return state;
  }
}

/** For the post-set summary: one line per flagged rep, with how to fix it. */
export function summarize(result: SetResult) {
  const valid = result.reps.filter((r) => r.valid);
  return {
    valid: valid.length,
    total: result.reps.length,
    formPct: valid.length ? Math.round((valid.reduce((s, r) => s + r.form_score, 0) / valid.length) * 100) : null,
    flagged: result.reps.filter((r) => !r.valid).map((r) => {
      const [what, fix] = (r.reason ?? 'Not counted').split(': ');
      return { rep: r.rep_no, what, fix: fix ?? null };
    }),
    /** Valid reps with something to improve. */
    tips: valid.filter((r) => r.reason).map((r) => ({ rep: r.rep_no, tip: r.reason! })),
    warning: result.warning,
  };
}
