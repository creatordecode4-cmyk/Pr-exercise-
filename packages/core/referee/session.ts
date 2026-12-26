// One live set: rep counter + anti-cheat + what the screen shows right now.
import { anyAngleActive, createHoldCounter, createRepCounter, faultsOf, judge, SMOOTHING_WINDOW, supportOf, type JudgeOptions } from './engine.ts';
import { FACING_LIMIT, facingRatio, movingAverage, poseView } from './geometry.ts';
import { createIntegrity, INTEGRITY_REASONS, type IntegrityEvent, type IntegrityFlags } from './integrity.ts';
import { trustedView } from './support/body.ts';
import { createSupportJudge, NOT_STANDING } from './support/judge.ts';
import { genuineFrame, lowerBodySeen } from './support/visible.ts';
import { createPositionGate, inPushupPosition } from './support/position.ts';
import { createStandingCheck } from './support/squat.ts';
import { CLOSE_TIP, closeSizes, createCloseCounter, HOLD_TOP, LEGS_UNVERIFIED_TIP, looksClose, TOO_CLOSE, UNVERIFIED_VIEW, UPPER_TIP, type ScaleView } from './support/close.ts';
import { createCueLog, type KneeCues } from './support/cues.ts';
import { createFrontWatch, KNEES_ON_FLOOR, LEGS_NOT_VISIBLE } from './front.ts';
import type { CycleCues, GateReason, LightFlags, TraceRow } from './support/cycle.ts';

/** One entry of the landmarks file's `cues`: knee cues (push-ups, close view) or pull-up / dip cues. */
export type RepCues = KneeCues | CycleCues;
import { SUPPORT } from './support/config.ts';
import { NO_PAUSE, stepPauseClock } from './explain.ts';
import type { BodyView, Decision, Exercise, Frame, Joint, Phase, RepEvent, SidePart } from './types.ts';

export const FACING_WARNING = 'Turn sideways so I can see your side';
/**
 * Side-view rules (the phone): facing the camera for longer than this, no rep is counted (the attempt in progress is
 * dropped and the counter waits for the top again once side-on). 2D elbow and leg angles mean nothing from the front.
 */
export const FACING_GATE_MS = 1000;
/** The "turn sideways" hint shows this long, then fades (Live.sideHint)... */
export const FACING_HINT_MS = 3500;
/** ...and comes back only after the person has been side-on this long and then faces the camera again. */
export const FACING_CLEAR_MS = 1500;
/**
 * Side-view rules: the last sure facing / side-on reading is kept this long when the shoulders or hips can't all be
 * seen (a joint dropping out for a few frames). After that the reading is 'unknown', and unknown counts nothing:
 * a missing far shoulder or hip never makes the person side-on.
 */
export const FACING_HOLD_MS = 1000;
/** facing = turned to the camera, side = side-on, unknown = can't tell (not both shoulders and both hips seen). */
export type SideOn = 'facing' | 'side' | 'unknown';

export type Live = {
  count: number;
  valid: number;
  /** Mean form score of counted reps, 0..100. null before the first rep. */
  formPct: number | null;
  phase: Phase | 'hold';
  /** One plain message, most important first: camera problem > support > form fault. Never the facing hint. */
  banner: string | null;
  /**
   * Side-view rules: "Turn sideways so I can see your side" for FACING_HINT_MS after the person turns to face the camera,
   * then null (the screen fades it out). Shown again only after FACING_CLEAR_MS side-on. Not an error banner.
   */
  sideHint?: string | null;
  /**
   * Side-view rules: reps are not being counted right now: facing the camera for over FACING_GATE_MS, or the shoulders
   * and hips not all seen for over FACING_HOLD_MS (side-on can't be told).
   */
  countingPaused?: boolean;
  /** Side-view push-ups, while counting is paused: the legs are not in the picture (LEGS_NOT_VISIBLE). null = seen. */
  legsHidden?: string | null;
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
  /**
   * Support checks only. 'close' = phone on the floor under the face; 'upper' = hips and legs out of the picture
   * (phone ahead, low). Both are counted from head / shoulder size and drop against a top baseline.
   */
  mode: 'normal' | ScaleView;
  /** Support checks with a posture gate: in a push-up position long enough for rep attempts to count. */
  inPosition: boolean | null;
  /**
   * Pull-ups counted by the body's own range because the bar and wrists are not in the picture (RANGE_LABEL). Shown
   * as a label, so the screen never claims chin-over-bar it could not see.
   */
  rangeBased?: boolean;
  /** The words for that label (RANGE_LABEL, or RANGE_BACK_LABEL when seen from behind). */
  rangeLabel?: string | null;
  /** Pull-ups / dips, not armed: why (see GateReason; the tip carries the words). null otherwise. */
  gateReason?: GateReason | null;
  /** Pull-ups / dips: show "I'm hanging, start counting" (not armed for a while with the body seen). */
  manualArm?: boolean;
  /**
   * Counting is active: a rep started now would be counted (in position long enough and the counter past its start
   * wait; pull-ups / dips: the gate armed and READY). Before that a rep already under way when it arms still counts.
   */
  armed?: boolean;
  /** Numbers for the hidden debug view: primary angle, whether it was inferred, live fault values. */
  debug: Record<string, number | string | boolean | null>;
};

export type FormLevel = 'good' | 'warn' | 'bad';

export type SetResult = {
  reps: RepEvent[];
  flags: IntegrityFlags;
  /** Set-level warning (machine-like timing). Not tied to one rep. */
  warning: string | null;
  /**
   * Full push-ups counted in the close / upper-body view: the legs were not seen, so knee push-ups could not be
   * detected. A label (UNVERIFIED_VIEW), not a rejection. null = every rep was judged with the legs in view or not applicable.
   */
  unverified?: string | null;
  /** Weak knee cues per rep counted in the close / upper-body view. Logged for tuning, never judged. */
  cues?: RepCues[];
  /**
   * Side-view rules: at least one counted rep was judged without the legs in view (Fault.unseen), so knee push-ups
   * could not be ruled out. A battle with this is sent as approximate (matchFlags) and marked for review.
   */
  approximate?: boolean;
  /** Side-view rules: ms the counting was paused because the person faced the camera (explained on the result screen). */
  pausedMs?: number;
};

export function createSession(ex: Exercise, aspect: number, opts: JudgeOptions = {}) {
  const counter = ex.kind === 'reps' ? createRepCounter(ex, { ...opts, aspect }) : createHoldCounter(ex, opts);
  const phaseNow = (): Phase | 'hold' => ('phase' in counter ? counter.phase as Phase : 'hold');
  // Any angle: the camera may face the person, so "turn sideways" is not a warning, the 3D fault measures are used,
  // and the anti-cheat watches the joints that stay in view from the front (the feet hide behind the body).
  const any = ex.kind === 'reps' && anyAngleActive(ex, opts) ? ex.anyAngle! : null;
  // Support checks: legs may be hidden (loose clothes), so the anti-cheat watches only the parts the count needs.
  const sup = supportOf(ex, opts);
  const supJudge = sup ? createSupportJudge(ex, sup) : null;
  const neededJoints = sup ? sup.needed.flatMap((part) => [`left_${part}`, `right_${part}`] as Joint[]) : null;
  // Pull-ups and dips: the nose is optional (out of the top of the picture when filmed from below, unseen from behind).
  // Lunges too: a phone close and low cuts the head off, and a lunge never needs it.
  // Support checks: "tracking jumped" only when the jump holds REP.JUMP_FRAMES frames (one blurred frame never voids a rep).
  // Side-view rules, exercises with leg checks (Fault.unseen): feet out of the picture make the rep approximate, not void.
  const legsOptional = !sup && !any && ex.kind === 'reps' && faultsOf(ex, opts).some((f) => f.unseen);
  const inFrameJoints = legsOptional ? ex.joints.filter((j) => !/_(ankle|heel|foot_index)$/.test(j)) : null;
  const integrity = createIntegrity(neededJoints ? { ...ex, joints: neededJoints } : any ? { ...ex, joints: any.joints } : inFrameJoints ? { ...ex, joints: inFrameJoints } : ex, aspect,
    { nose: sup?.cycle === undefined && !sup?.torsoDrop, jumpFrames: opts.support ? SUPPORT.REP.JUMP_FRAMES : 1 });
  // Phone close under the face: its own counter and its own frame check (only head and shoulders are in view).
  const repCounter = ex.kind === 'reps' ? (counter as ReturnType<typeof createRepCounter>) : null;
  // Pull-ups and dips: the cycle counter keeps its own position gate (hanging / supported) and judges from the front too.
  const cycle = sup?.cycle !== undefined && repCounter !== null;
  const closeOk = sup?.close === true && ex.kind === 'reps';
  // Full push-ups: a seen knee on the floor voids the rep; in the close / upper view the set is labelled unverified.
  const strictKnees = sup?.strictKnees === true && sup.cheats.includes('knees_down') && ex.kind === 'reps';
  let unverified = false;
  const cueLog = createCueLog();
  // Close / upper-body view: camera problems void a rep only when sustained (a blurred frame, wrists at the edge:
  // never). Close watches the eyes (shoulders often out of the picture); upper the shoulders. The nose is always
  // watched too (keyJoints adds it).
  const scaleIntegrity = (v: ScaleView) => createIntegrity({ ...ex, joints: v === 'close' ? ['left_eye', 'right_eye'] : ['left_shoulder', 'right_shoulder'] }, aspect,
    { episodeMs: SUPPORT.UPPER.EPISODE_MS, jumpFrames: SUPPORT.UPPER.JUMP_FRAMES });
  let closeIntegrity: ReturnType<typeof createIntegrity> | null = null;
  const scaleFlags = { out_of_frame: 0, low_confidence: 0, pose_jump: 0 };
  let close: ReturnType<typeof createCloseCounter> | null = null;
  let scaleView: ScaleView = 'close';
  let closeRun = 0, notCloseRun = 0, scaleRun = 0, normalRun = 0, closeSince = 0;
  const endScale = () => {
    if (closeIntegrity) { const f = closeIntegrity.flags; scaleFlags.out_of_frame += f.out_of_frame; scaleFlags.low_confidence += f.low_confidence; scaleFlags.pose_jump += f.pose_jump; }
    close = null; closeIntegrity = null;
    cueLog.reset();
  };
  const position = sup?.position ? createPositionGate() : null;
  /** Phone tilt from the motion sensor (degrees up, web), taken out of the standing check's 3D torso tilt. */
  let sensorPitch: number | null = null;
  // Standing exercises (squat): standing in view, not walking. Push-ups: in a push-up position.
  const standing = sup?.position === 'standing' ? createStandingCheck({ travels: sup.travels }) : null;
  const live = faultsOf(ex, opts).filter((f) => f.live);
  const liveMeasure = live.map((f) => counter.measureOf(f.id) ?? f.measure);
  const smoothLive = live.map(() => movingAverage(SMOOTHING_WINDOW));
  const smoothFacing = movingAverage(SMOOTHING_WINDOW * 2);
  // Side-view rules: facing the camera pauses counting (FACING_GATE_MS) and shows a hint that fades.
  const sideOnly = !any && !cycle && !sup?.anyView;
  let facingSince: number | null = null; // facing the camera since (null = side-on)
  let sideOnSince: number | null = null; // side-on since (null = facing)
  let hintAt: number | null = null; // when the current hint started (null = may show again)
  let sureSide: SideOn = 'unknown'; // the last sure reading (both shoulders and both hips seen)
  let sureAt: number | null = null; // when it was taken
  let needSide = true; // since the last 'unknown' (and at the start) no sure side-on reading yet: nothing counts
  // Faults that make a rep approximate when never measured (legs out of view). Plain side-view rules only.
  const unseenFaults = legsOptional ? faultsOf(ex, opts).filter((f) => f.unseen) : [];
  let approximate = false;
  // Push-ups seen from the front: never counted, but told why at once (front.ts).
  const frontWatch = sideOnly && legsOptional && ex.support?.strictKnees === true ? createFrontWatch() : null;
  let pauseClock = NO_PAUSE;

  const reps: RepEvent[] = [];
  const repMs: number[] = [];
  let repStart: number | null = null; // reps exercises: when the current attempt began
  let taint: IntegrityEvent | null = null; // a camera problem during the current rep
  /** Clean frames seen at the top since the last camera problem. A rep that starts right after a
   *  problem keeps the flag: the counter may have missed the real start while the body was hidden. */
  let cleanTop = 0;
  const CLEAN_TOP_FRAMES = 5;
  let state: Live = { count: 0, valid: 0, formPct: null, phase: 'waiting', banner: null, badParts: [], facingCamera: false, lastRep: null, level: 'good', view: null, tip: null, mode: 'normal', inPosition: null, debug: {} };

  let t0: number | null = null; // first frame of the set ("Go"): rep times are measured from here
  // Warm-up (the web's 3-2-1): frames are judged so the gate and baselines are ready at "Go", but reps finished before
  // it are dropped. A rep still under way at "Go" counts when it ends.
  let warming = false;
  let tFirst: number | null = null;
  // The decision log: frame times (converted to ms since "Go" when read).
  const log: Decision[] = [];
  let seenDec = 0;
  const decide = (d: Decision) => { log.push(d); if (log.length > 2000) log.shift(); };
  /** Copy the counter's silent / dropped decisions (judged reps are logged by record, with the session's final word). */
  const syncDecisions = () => {
    const ds = repCounter?.decisions ?? [];
    for (; seenDec < ds.length; seenDec++) if (ds[seenDec].kind === 'silent' || ds[seenDec].kind === 'dropped') decide(ds[seenDec]);
  };
  const lastCounterDecision = (t: number) => { const ds = repCounter?.decisions; const d = ds?.[ds.length - 1]; return d && d.at_ms === t ? d : null; };
  const record = (judged: RepEvent, t: number, judgeSupport = true): RepEvent | null => {
    const rep = supJudge && judgeSupport ? supJudge.endRep(judged) : judged;
    const c = lastCounterDecision(t);
    if (warming) {
      decide({ at_ms: t, kind: 'dropped', reason: 'before "Go": finished during the countdown', excursion: c?.excursion ?? null, need: null });
      taint = null;
      return null;
    }
    // Numbered by the session: reps can come from the normal or the close-mode counter.
    const timed = { ...rep, rep_no: reps.length + 1, at_ms: Math.max(0, Math.round(t - (t0 ?? t))) };
    // Legs never seen during the rep: it counts, but only as approximate (never as a clean rep).
    const unseen = unseenFaults.find((f) => !(f.id in rep.angles));
    const approx = unseen && timed.valid ? { ...timed, reason: timed.reason ?? unseen.unseen! } : timed;
    const out = taint ? { ...timed, valid: false, reason: INTEGRITY_REASONS[taint] } : approx;
    if (unseen && out.valid) approximate = true;
    taint = null;
    reps.push(out);
    decide({ at_ms: t, kind: !out.valid ? 'not_counted' : out.reason ? 'partial' : 'counted', reason: out.reason, excursion: c?.excursion ?? null, need: c?.need ?? null, ...(c?.leg !== undefined ? { leg: c.leg } : {}) });
    return out;
  };

  return {
    get live() { return state; },
    /**
     * Per-rep cues for the "Save landmarks" file, never judged: weak knee cues (close / upper-body view) and the
     * pull-up / dip signals of each judged attempt.
     */
    get cues(): RepCues[] { return [...cueLog.all, ...(repCounter?.cues ?? [])]; },
    /** Pull-ups and dips: the last few hundred frames of signals and counter state (?debug=1 and the landmarks file). */
    get trace(): TraceRow[] | null { return repCounter?.trace ?? null; },
    /** Pull-ups / dips: the user pressed "I'm hanging, start counting". No-op for other exercises. */
    armNow() { if (cycle) repCounter!.armNow(); },
    /** Pull-ups / dips: lighting from the web check (support/light.ts). No-op for other exercises. */
    setLight(l: LightFlags) { if (cycle) repCounter!.setLight(l); },
    /** Pull-ups / dips: phone tilt from the motion sensor (degrees up from level, null = none). Shown and logged only. */
    setCameraPitch(deg: number | null) { sensorPitch = deg === null || !Number.isFinite(deg) ? null : deg; repCounter?.setCameraPitch?.(deg); },
    /**
     * Warm-up: judge frames (gate, baselines) without recording reps, until goLive(). The web calls it at the start of
     * the 3-2-1 so counting is already armed at "Go".
     */
    warmUp() { warming = true; },
    /** "Go": rep times are measured from the next frame; reps from now on are recorded. */
    goLive() { if (warming) { warming = false; t0 = null; } },
    /** Every attempt's outcome so far (see Decision), `at_ms` in ms since "Go" (negative = during the warm-up). */
    get decisions(): Decision[] { const base = t0 ?? tFirst ?? 0; return log.map((d) => ({ ...d, at_ms: Math.round(d.at_ms - base) })); },

    push(input: Frame): Live {
      tFirst ??= input.t;
      if (!warming) t0 ??= input.t;
      // Support checks: only genuinely seen points (inside the picture, legs confident). Invented ones are missing.
      const frame = sup ? genuineFrame(input, aspect, sup.upperEdge) : input;
      // The lower body genuinely in the picture (not invented): the strict knee check runs only then.
      const legsSeen = sup ? lowerBodySeen(input, aspect) : false;

      // Close / upper-body view: entered and left with hysteresis, so it doesn't flicker.
      if (closeOk) {
        const near = looksClose(frame);
        const sz = closeSizes(frame);
        const upper = !legsSeen && (sz.shoulders !== null || sz.eye !== null || sz.arm !== null);
        const want = near || upper;
        closeRun = near ? closeRun + 1 : 0;
        notCloseRun = near ? 0 : notCloseRun + 1;
        scaleRun = want ? scaleRun + 1 : 0;
        normalRun = want ? 0 : normalRun + 1;
        if (!close && (closeRun >= SUPPORT.CLOSE.ENTER_FRAMES || scaleRun >= SUPPORT.UPPER.ENTER_FRAMES)) {
          scaleView = closeRun >= SUPPORT.CLOSE.ENTER_FRAMES ? 'close' : 'upper';
          close = createCloseCounter(() => scaleView); closeSince = frame.t; taint = null;
          closeIntegrity = scaleIntegrity(scaleView);
          repCounter?.reset();
        } else if (close && normalRun >= SUPPORT.CLOSE.LEAVE_FRAMES) { endScale(); taint = null; }
        else if (close) {
          // Only the badge and tips change between close and upper; the count goes on.
          if (scaleView === 'upper' && closeRun >= SUPPORT.CLOSE.ENTER_FRAMES) scaleView = 'close';
          else if (scaleView === 'close' && notCloseRun >= SUPPORT.CLOSE.LEAVE_FRAMES) scaleView = 'upper';
        }
      }
      if (close) return pushClose(frame);

      const event = integrity.push(frame);
      if (event) taint = event;

      const before = phaseNow();
      const p = sup ? trustedView(poseView(frame), sup.inferable) : poseView(frame);
      // Posture gate: no rep attempts unless in position (push-up position, or standing in view) held about a
      // second. Lost = start over (a rep in progress is dropped, the squat's standing baseline is taken again).
      let inPos: boolean | null = null;
      // This frame clearly out of position (standing up from push-ups, walking): the counter is not fed.
      let outNow = false;
      if (position && repCounter) {
        const inRep = repCounter.phase === 'goingDown' || repCounter.phase === 'bottom' || repCounter.phase === 'goingUp';
        const was = position.active;
        const v = standing ? standing.push(p, frame.t, inRep, sensorPitch) : inPushupPosition(p, sup!.position as 'prone' | 'pike');
        inPos = position.push(v, frame.t);
        // Armed: a frame out of position is handled by the gate's own LOST_MS (a dropout or one odd frame never drops
        // the rep). Not armed yet: an out-of-position frame ends the shadow attempt.
        outNow = !inPos && v === false;
        // Web: before the gate has armed the counter runs in the shadow (fed while in position, not out of it), so a rep
        // already under way when the gate arms (the first rep, started right after getting into position) still counts.
        // Out of position (or the gate lost) = the attempt in progress is dropped, as before.
        const shadow = opts.support === true;
        if (shadow ? (outNow && repCounter.phase !== 'waiting') || (was && !inPos) : !inPos && (repCounter.phase !== 'waiting' || (was && standing))) repCounter.reset();
        if (!shadow && !inPos) outNow = true;
      }
      // Facing the camera (side-view rules): over FACING_GATE_MS, the attempt in progress is dropped and nothing is fed.
      // Sure only with both shoulders AND both hips seen: with one of them missing the shoulder width (or the torso)
      // is wrong, and a turned body can read as side-on. Then the last sure reading holds for FACING_HOLD_MS, and
      // after that it is 'unknown', which counts nothing.
      const sure = p.get('left_shoulder') && p.get('right_shoulder') && p.get('left_hip') && p.get('right_hip');
      const ratio = facingRatio(p);
      if (sideOnly && sure && ratio !== null) { sureSide = smoothFacing(ratio) >= FACING_LIMIT ? 'facing' : 'side'; sureAt = frame.t; }
      const sideOn: SideOn = !sideOnly ? 'side' : sureAt !== null && frame.t - sureAt <= FACING_HOLD_MS ? sureSide : 'unknown';
      const facing = sideOn === 'facing';
      // Counting (re)starts only from a sure side-on reading: after 'unknown', facing the camera never gets the
      // FACING_GATE_MS grace a side-on person gets when they turn for a moment.
      if (sideOn === 'unknown') needSide = true;
      else if (sideOn === 'side') needSide = false;
      if (facing) {
        facingSince ??= frame.t; sideOnSince = null; hintAt ??= frame.t;
      } else if (sideOn === 'side') {
        facingSince = null; sideOnSince ??= frame.t;
        if (hintAt !== null && frame.t - sideOnSince >= FACING_CLEAR_MS) hintAt = null;
      }
      const paused = repCounter !== null && (sideOn === 'unknown' || needSide || (facingSince !== null && frame.t - facingSince >= FACING_GATE_MS));
      if (paused && repCounter!.phase !== 'waiting') repCounter!.reset();
      if (!warming) pauseClock = stepPauseClock(pauseClock, frame.t, paused);
      const front = frontWatch?.(p, frame.t, paused) ?? null;
      let rejected: RepEvent | null = null;
      if (front?.reject) {
        // The camera-problem mark belongs to the next side-on rep: it must neither hide this reason nor be used up here.
        const kept = taint;
        taint = null;
        rejected = record({ rep_no: 0, valid: false, reason: KNEES_ON_FLOOR, form_score: 0.5, angles: {} }, frame.t);
        taint = kept;
      }
      const sideHint = facing && hintAt !== null && frame.t - hintAt < FACING_HINT_MS ? FACING_WARNING : null;
      let rep = outNow || paused ? null : counter.push(frame);
      // Ended before the gate armed (shadow counter): not a rep, logged with the reason.
      if (rep && position && inPos === false && !position.due(frame.t)) {
        decide({ at_ms: frame.t, kind: 'dropped', reason: 'position gate not armed yet (get into position and hold still)', excursion: lastCounterDecision(frame.t)?.excursion ?? null, need: `${SUPPORT.POSITION.HOLD_MS} ms in position` });
        rep = null;
      }
      if (cycle) inPos = repCounter!.gate;
      if (cycle && inPos === false) rep = null;
      const after = phaseNow();
      const angleNow = 'angle' in counter && typeof counter.angle === 'number' ? counter.angle : null;
      // Before the rep is recorded, so this frame's evidence belongs to the rep that just ended.
      const supLive = inPos === false ? null : supJudge?.push(p, frame.t, after, angleNow, legsSeen) ?? null;

      if (event || integrity.troubled) cleanTop = 0;
      else if (after === 'up') cleanTop++;
      if (before === 'up' && after === 'goingDown') {
        repStart = frame.t;
        // a problem while resting at the top, with clean frames since, doesn't count against the next rep
        if (cleanTop >= CLEAN_TOP_FRAMES) taint = null;
      }
      let done: RepEvent | null = rejected;
      if (rep) {
        done = record(rep, frame.t);
        // only full reps (down and back to lockout) say anything about rhythm
        if (done && repStart !== null && after === 'up') repMs.push(frame.t - repStart);
        repStart = after === 'goingDown' ? frame.t : null;
      }
      syncDecisions();

      const reps_ = ex.kind === 'reps' ? (counter as ReturnType<typeof createRepCounter>) : null;
      const view = reps_?.view ?? null;
      let failing = false;
      const debug: Live['debug'] = {
        phase: after,
        [ex.kind === 'reps' ? ex.primary.name : 'hold']: 'angle' in counter && typeof counter.angle === 'number' ? Math.round(counter.angle) : null,
        inferred: 'inferred' in counter ? Boolean(counter.inferred) : false,
        facing: ratio === null ? null : Math.round(ratio * 100) / 100,
        ...(sideOnly ? { sideOn } : {}),
        ...(any ? { view, source: reps_?.source ?? null } : {}),
        ...(supLive?.debug ?? {}),
        ...(repCounter?.debug ?? {}),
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
      // About to switch to the upper-body view (lower body not in the picture): parts at the edge are expected there.
      const switching = close === null && scaleRun > 0 && trouble === 'out_of_frame';
      const camera = trouble && !switching ? INTEGRITY_REASONS[trouble] : null;
      // Standing gate closed (bent over, leaning, walking, out of view): say how to start, calmly unless ENFORCE.
      const notStanding = standing !== null && inPos === false;
      const support = supLive?.banner ?? (notStanding && SUPPORT.ENFORCE ? NOT_STANDING : null);
      const cheating = support !== null && support !== NOT_STANDING;

      const valid = reps.filter((r) => r.valid);
      state = {
        count: reps.length,
        valid: valid.length,
        formPct: reps.length ? Math.round((reps.reduce((s, r) => s + r.form_score, 0) / reps.length) * 100) : null,
        // Not in position yet: the shadow counter's phase is not an attempt, so the screen says "waiting".
        phase: inPos === false ? 'waiting' : after,
        // Facing the camera: form faults read from the front mean nothing, so only the hint (sideHint) speaks.
        // Knees on the floor is the exception: seen from the front too (front.ts).
        banner: front?.kneesDown ? KNEES_ON_FLOOR : facing ? null : camera ?? support ?? active[0]?.message ?? null,
        sideHint,
        countingPaused: paused,
        legsHidden: front?.legsHidden ? LEGS_NOT_VISIBLE : null,
        badParts: front?.kneesDown ? ['knee'] : facing ? [] : [...new Set(active.flatMap((f) => f.parts))],
        facingCamera: facing,
        lastRep: done ?? state.lastRep,
        level: front?.kneesDown || (failing || cheating) && !facing && !camera ? 'bad' : facing || camera || support || active.length ? 'warn' : 'good',
        view,
        // Front view (squat): depth is estimated, so say where the phone gives the exact one.
        tip: (cycle ? repCounter!.tip : null) ?? supLive?.tip ?? (notStanding && !SUPPORT.ENFORCE ? NOT_STANDING : null) ?? (view === 'front' && sup?.frontTip ? sup.frontTip : null),
        mode: 'normal',
        inPosition: inPos,
        rangeBased: cycle ? repCounter!.rangeBased : false,
        rangeLabel: cycle ? repCounter!.rangeLabel ?? null : null,
        gateReason: cycle ? repCounter!.gateReason : null,
        manualArm: cycle ? repCounter!.manualOffered : false,
        armed: repCounter ? repCounter.armed && inPos !== false : ex.kind === 'hold',
        debug: { ...debug, ...(position ? { position: inPos } : {}) },
      };
      return state;
    },

    /** Ends the set. Reps in progress are dropped (not judged). */
    finish(): SetResult {
      const identical = integrity.finishTiming(repMs);
      const flags = integrity.flags;
      if (close) endScale();
      flags.out_of_frame += scaleFlags.out_of_frame; flags.low_confidence += scaleFlags.low_confidence; flags.pose_jump += scaleFlags.pose_jump;
      return { reps: [...reps], flags, warning: identical ? INTEGRITY_REASONS.identical_timing : null, unverified: unverified ? UNVERIFIED_VIEW : null, cues: [...cueLog.all, ...(repCounter?.cues ?? [])], approximate, pausedMs: Math.round(pauseClock.ms) };
    },
  };

  /** One frame in close mode: face and shoulder size against the top baseline. No form faults (not visible). */
  function pushClose(frame: Frame): Live {
    const c = close!;
    const event = closeIntegrity!.push(frame);
    if (event) taint = event;
    const before = c.phase;
    // Upper-body view: hands clearly above the shoulders = not on the floor (standing near the phone): paused.
    const handsUp = scaleView === 'upper' && handsAboveShoulders(frame);
    const rep = handsUp ? null : c.push(frame);
    if (!handsUp) cueLog.push(frame);
    if (before === 'up' && c.phase === 'down') repStart = frame.t;
    let done: RepEvent | null = null;
    if (rep) {
      done = record(rep, frame.t, false);
      if (done) {
        cueLog.take(done.rep_no, scaleView);
        if (strictKnees) unverified = true;
        if (repStart !== null) repMs.push(frame.t - repStart);
      }
      repStart = null;
    }
    const noBase = !c.hasBaseline && frame.t - closeSince >= SUPPORT.CLOSE.BASELINE_TIMEOUT_MS;
    const trouble = closeIntegrity!.troubled;
    const banner = noBase ? (scaleView === 'close' ? TOO_CLOSE : HOLD_TOP) : trouble ? INTEGRITY_REASONS[trouble] : null;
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
      tip: strictKnees ? LEGS_UNVERIFIED_TIP : scaleView === 'close' ? CLOSE_TIP : UPPER_TIP,
      mode: scaleView,
      inPosition: null,
      armed: c.hasBaseline,
      debug: {
        mode: scaleView, baseline: c.hasBaseline, phase: c.phase, handsUp,
        size: c.ratio === null ? null : Math.round(c.ratio * 100) / 100, drop: c.drop === null ? null : Math.round(c.drop * 100) / 100,
      },
    };
    return state;
  }
}

/** Both wrists genuinely seen clearly above the shoulders (by UPPER.WRIST_ABOVE shoulder widths). */
function handsAboveShoulders(f: Frame): boolean {
  const s = closeSizes(f);
  const lw = f.j.left_wrist, rw = f.j.right_wrist;
  if (!lw || !rw || s.shY === null) return false;
  const scale = Math.max(s.shoulders ?? 0, s.arm ?? 0);
  return scale > 0 && Math.max(lw[1], rw[1]) < s.shY - SUPPORT.UPPER.WRIST_ABOVE * scale;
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
    /** "Unverified view: legs not visible" when full push-ups were counted without the legs in the picture. */
    unverified: result.unverified ?? null,
  };
}
