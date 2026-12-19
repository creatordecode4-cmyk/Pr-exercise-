// Referee types. Pure data: no camera, no React.
import type { CycleModel } from './support/cycle.ts';

/** Pose landmarks the referee reads (names as in MediaPipe / ML Kit pose). */
export type Joint =
  | 'nose'
  | 'left_shoulder' | 'right_shoulder'
  | 'left_elbow' | 'right_elbow'
  | 'left_wrist' | 'right_wrist'
  | 'left_hip' | 'right_hip'
  | 'left_knee' | 'right_knee'
  | 'left_ankle' | 'right_ankle'
  | 'left_heel' | 'right_heel'
  | 'left_foot_index' | 'right_foot_index'
  // Eyes: only the web's close mode reads them (face size). Recordings and the phone app don't carry them.
  | 'left_eye' | 'right_eye'
  // Ears: seen from the back too (the back-view head signal). Web only, like the eyes.
  | 'left_ear' | 'right_ear';

/**
 * Point + detector confidence (0..1).
 * From the camera: x, y in image units where 1 = image height (x is multiplied by width/height so
 * angles are not squashed), origin top-left, y DOWN. z is kept for recordings but the referee
 * ignores it: detectors guess depth badly, so every rule is 2D from a side view.
 */
export type Landmark = [x: number, y: number, z: number, visibility: number];
export type Vec = [x: number, y: number, z: number];

export type Frame = {
  /** Milliseconds since start. */
  t: number;
  j: Partial<Record<Joint, Landmark>>;
  /**
   * Optional 3D "world" landmarks (MediaPipe pose world landmarks): metres, origin between the hips, camera axes
   * (x right, y down, z away from the camera). Angles from these do not depend on where the camera is.
   * Only read by sessions that opt into any-angle judging (see RepExercise.anyAngle); the phone app does not send them.
   */
  w?: Partial<Record<Joint, Vec>>;
};

/** Where the camera sees the body from. */
export type BodyView = 'front' | 'side' | 'back';
/**
 * Where a primary angle came from: 3D world points, 2D picture points, both agreeing, or (front view, no 3D) shoulder
 * drop. Squats also: 'legs' = thigh / shin height against standing (front view), 'hips' = hip drop (knees hidden).
 */
export type AngleSource = 'world' | '2d' | 'blend' | 'shoulders' | 'legs' | 'hips';

/** Whether the exercise is ready for real use. UNTUNED = thresholds not yet checked on real recordings. */
export type Tuning = 'synthetic' | 'untuned';

/** Reads a frame. Returns null for joints that are missing or low-confidence. */
export type SidePart = 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle' | 'heel' | 'foot_index';

/** Reads a frame in 2D (z is dropped). Returns null for joints that are missing or low-confidence. */
export type PoseView = {
  get(j: Joint): Vec | null;
  /** The given part on whichever side the camera sees best this frame (side-view exercises). */
  side(part: SidePart): Vec | null;
  /** Detector confidence of a joint, 0 when missing. */
  vis(j: Joint): number;
  /** 3D world point (metres, camera axes) of a joint the camera sees (2D confidence >= MIN_VISIBILITY), else null. */
  world(j: Joint): Vec | null;
};

/** A measure that keeps state between frames (one per set), e.g. to bridge a hidden joint. */
export type TrackedMeasure = Measure & {
  /** true when the last value was worked out from other joints rather than seen directly. */
  inferred: boolean;
};

export type Measure = (p: PoseView) => number | null;

/** The primary measure used when judging from any camera angle: also says what it saw. */
export type AnyAngleMeasure = TrackedMeasure & {
  /** Front or side view right now (null until the body is seen). */
  view: BodyView | null;
  /** Where the last value came from (null when there was none). */
  source: AngleSource | null;
};

/** Known ways to cheat with support (see support/judge.ts for what each looks at). */
export type CheatId =
  | 'knees_down' // push-up from the knees / plank resting on the knees
  | 'hands_raised' // push-up hands on a raised surface
  | 'hand_on_thigh' // a hand on the thigh instead of the floor
  | 'body_shift' // rocking / shifting the body over the hands
  | 'bounce' // bouncing out of the bottom
  | 'hand_anchor' // a hand held on a chair, table or wall while the body moves
  | 'hands_on_knees' // pushing on the knees to stand up
  | 'knee_cave' // knees collapsing inward (front view)
  | 'lean'; // leaning on something between reps (standing exercises)

/**
 * Optional, opt-in (createSession(..., { support: true })): how to judge this exercise fairly when joints are hidden
 * (loose clothes, hair, furniture, low light), and which support / cheat checks apply. One shared framework
 * (referee/support), declared per exercise. Callers that don't opt in keep the old rules.
 */
export type SupportSpec = {
  /** Parts the count truly needs (one side is enough). The count waits for these; the anti-cheat watches them. */
  needed: readonly SidePart[];
  /** Parts that may be hidden: worked out from the visible ones, or their checks are skipped. Never an error. */
  inferable: readonly SidePart[];
  /** One calm tip when an inferable part stays hidden. */
  hiddenTip: string;
  /** Standing exercise: confirm the person stands upright on their own before reps count. */
  standing?: boolean;
  /**
   * The exercise itself moves the body across the picture (walking lunges): the "walking in front of the phone" check
   * of the standing gate is off; the exercise's own measure must ignore travel (the lunge measures from the feet).
   */
  travels?: boolean;
  /** The measures read any camera angle (3D, or the body's own axis): no "turn sideways" banner when facing the phone. */
  anyView?: boolean;
  /** Which support / cheat checks apply. */
  cheats: readonly CheatId[];
  /** Thresholds for the knee check (push-up from the top, or a straight-arm / forearm plank). */
  kneeTorsoDeg?: { weak: number; strong: number };
  /** Posture gate: count rep attempts only in this position (push-ups: 'prone'; pike push-up: 'pike'; squat: 'standing'). */
  position?: 'prone' | 'pike' | 'standing';
  /**
   * Faults judged INSTEAD of the exercise's own with support checks on (the web app). The phone app keeps the old
   * ones. Squats: partial depth is a tip, not a rejection.
   */
  faults?: readonly Fault[];
  /** Shortest rep attempt (left the top -> back) with support checks on. Default SUPPORT.MIN_ATTEMPT_MS. */
  minAttemptMs?: number;
  /** A calm tip shown while the camera sees the person from the front (e.g. "depth is estimated"). */
  frontTip?: string;
  /**
   * Full push-ups: a knee seen on the floor (legs genuinely in the picture) voids the rep even while the other cheat
   * checks are tips only (config: PUSHUP.KNEE_STRICT). In the close / upper-body view the legs are not seen, so
   * the set is labelled unverified instead.
   */
  strictKnees?: boolean;
  /** Close mode (phone on the floor under the face) may count this exercise from the face and shoulder size. */
  close?: boolean;
  /** Replacement measures that work with hidden joints, made once per set. */
  measures?: () => { primary?: TrackedMeasure; faults?: Partial<Record<string, Measure>> };
  /**
   * Pull-ups and dips: counted one attempt per full cycle by support/cycle.ts (its own signals, hysteresis and
   * position gate: hanging from the bar / supported on the bars) instead of the angle state machine.
   */
  cycle?: () => CycleModel;
  /**
   * Lunges: when no foot was seen during the first standing dwell (phone close, feet out of the picture), count by
   * the shoulders' and hips' drop per torso length instead (support/torso-drop.ts, count tier "approximate").
   */
  torsoDrop?: boolean;
  /**
   * Upper-body joints count as genuinely seen down to this distance from the picture edge (picture heights), instead of
   * SUPPORT.EDGE. Pull-ups and dips filmed from the floor: the elbows really are near the top edge. Legs keep EDGE.
   */
  upperEdge?: number;
  /** Shown as a calm tip while the cycle counter's position gate is closed (e.g. "Hang from the bar…"). */
  positionTip?: string;
};

/** A form check. Judged on one value per rep (`stat`), from a smoothed per-frame measure. */
export type Fault = {
  id: string;
  measure: Measure;
  /** Which value over the rep is judged: its lowest or highest. Ignored by hold exercises. */
  stat: 'min' | 'max';
  /** Which direction is wrong. */
  bad: 'above' | 'below';
  /** Past this: valid, but lower form score. */
  warn: number;
  /** Past this: the rep does not count. */
  fail: number;
  /** Plain words, shown to the user: "What's wrong: how to fix it". */
  message: string;
  /**
   * Judge this fault on the counter's own smoothed primary angle (which bridges short dropouts) instead of
   * `measure`. Used for depth checks on the primary angle.
   */
  fromPrimary?: boolean;
  /** Body parts drawn red on the skeleton while this fault is active. */
  parts: readonly SidePart[];
  /**
   * true: posture you can see any moment (hips sagging) -> shown live while it happens.
   * false: judged once per rep (depth) -> only in the rep result.
   */
  live: boolean;
  /**
   * Set: when this fault could not be measured at all during a rep (its joints never seen), the rep still counts but
   * only as APPROXIMATE, with this note (SetResult.approximate; a battle is then marked for review). Plain side-view
   * rules only: with support checks hidden legs have their own label (SetResult.unverified).
   */
  unseen?: string;
  /** When this fault fails a rep, its message is the reason shown, ahead of any other failure (e.g. knee push-ups). */
  first?: boolean;
};

export type RepExercise = {
  id: string;
  name: string;
  kind: 'reps';
  tuning: Tuning;
  /** Where the phone should be. Shown to the user before the set. */
  camera: string;
  /** Landmarks used (documentation + what the camera layer must deliver). */
  joints: readonly Joint[];
  /** The angle that drives the rep state machine (e.g. elbow for push-ups). Degrees. */
  primary: {
    name: string;
    measure: Measure;
    /** Locked out at or above this. */
    top: number;
    /** A rep attempt starts below this. */
    start: number;
    /** "Bottom" phase at or below this. */
    bottom: number;
    /** Degrees the angle must move back before the phase flips. Stops jitter counting as reps. */
    hysteresis: number;
    lockoutMessage: string;
    /** Optional stateful version of `measure`, made once per set (bridges joints hidden for a moment). */
    track?: () => TrackedMeasure;
  };
  faults: readonly Fault[];
  /**
   * Optional: how to judge this exercise from ANY camera angle (front or side), used only when a session opts in
   * (createSession(..., { anyAngle: true })). Uses 3D world landmarks when the frame has them.
   */
  anyAngle?: {
    /** Replaces primary.track. */
    track: () => AnyAngleMeasure;
    /** Replacement measures for faults, by fault id (e.g. a body line that works in 3D). */
    faults: Partial<Record<string, Measure>>;
    /** Joints the anti-cheat needs in view: facing the camera the feet are often hidden behind the body. */
    joints: readonly Joint[];
  };
  support?: SupportSpec;
};

export type HoldExercise = {
  id: string;
  name: string;
  kind: 'hold';
  tuning: Tuning;
  camera: string;
  joints: readonly Joint[];
  /** Seconds of hold that make one "rep" (see plank.ts for why). */
  secondsPerRep: number;
  faults: readonly Fault[];
  support?: SupportSpec;
};

export type Exercise = RepExercise | HoldExercise;

/** One judged rep. Matches the rep_events table (rep_no, valid, reason, form_score, angles). */
export type RepEvent = {
  rep_no: number;
  valid: boolean;
  /** Plain-words reason: why it didn't count, or what to improve. null = clean. */
  reason: string | null;
  /** 0..1 */
  form_score: number;
  /** Key values for this rep (degrees or ratios), rounded. */
  angles: Record<string, number>;
  /** When the rep ended, ms since the set's first frame. Set by the live session; the server checks rhythm with it. */
  at_ms?: number;
};

export type Phase = 'waiting' | 'up' | 'goingDown' | 'bottom' | 'goingUp';

/**
 * One judged or ignored movement, for the decision log (?debug=1, Save landmarks, the replay tool). Every attempt the
 * counter saw ends in exactly one of these:
 *   counted      a valid rep;
 *   partial      counted with a tip (e.g. not fully locked out, partial depth);
 *   not_counted  judged and rejected ("not counted": too fast, not deep enough, camera problem...);
 *   silent       a movement ignored without a "not counted" (below the attempt threshold, too short, a spike);
 *   dropped      an attempt in progress thrown away (out of position, tracking lost, the gate not armed yet).
 */
export type Decision = {
  /** ms since the set's first frame. */
  at_ms: number;
  kind: 'counted' | 'partial' | 'not_counted' | 'silent' | 'dropped';
  /** The exact reason in plain words (for counted reps: the tip, or null). */
  reason: string | null;
  /** How far the movement went (degrees of the main angle, or progress for pull-ups / dips), if known. */
  excursion?: number | null;
  /** The threshold it was judged against, in words (e.g. "attempt needs 35° from the top"). */
  need?: string | null;
  /** Lunges: the leg in front at the deepest point. */
  leg?: 'left' | 'right' | null;
};
