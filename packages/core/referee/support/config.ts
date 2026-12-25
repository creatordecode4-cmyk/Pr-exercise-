// EVERY threshold of the hidden-joint and support/cheat checks, in one place, so they can be tuned later.
// All are UNTUNED first guesses, checked only on synthetic landmark sequences (tests/support.test.ts).
//
// Units:
//   T     = torso length (shoulder to hip) in the same space as the points (picture units or metres).
//           Everything about distances is a share of T, so it does not matter how far the phone is.
//   deg   = degrees. deg/s = degrees per second of the rep's main angle.
//   frames = camera frames in a row (about 20-30 per second on a phone).
//
// Rules that keep false alarms down (the user asked: "prefer counted with a tip over wrongly rejecting a clean rep"):
//   - Each check has a WEAK level (rep still counts, a tip is shown) and a STRONG level (not counted).
//   - A per-frame signal must hold for LATCH_FRAMES frames in a row before it counts, and goes away the same way.
//   - Leg joints (knees, ankles, heels, toes) are only trusted at TRUST_CONF, above the referee's usual 0.5:
//     loose trousers give leg points that are confidently wrong.
//   - A fault worked out from inferred (not seen) joints is scaled down by INFERRED_WEIGHT.

/**
 * The ONLY exercises the camera is used for: ranked 1v1 matches (wired in a later PR). Solo workouts never open the
 * camera. Ids are the exercises table / catalog ids ('pullup'; the spec's 'pull_up' does not exist).
 * Push-up is hidden from NEW matches for now. Its referee stays: old push-up battles are still played, judged and
 * shown, and the server still accepts 'pushup' (migration 20261221000000), so bringing it back is only this line.
 */
export const MATCH_CAMERA_EXERCISES = ['squat', 'pullup', 'plank'] as const;
export type MatchCameraExercise = (typeof MATCH_CAMERA_EXERCISES)[number];

export const SUPPORT = {
  /**
   * Real videos (Dec 2026): with the legs out of frame the detector INVENTS hips, knees and ankles, and the cheat
   * checks fired on almost every rep. Until they are tuned on real recordings every support / cheat check is a TIP
   * ONLY: a rep is never "not counted" because of one. Set true to let strong evidence void a rep again.
   */
  ENFORCE: false,
  /**
   * "Genuinely visible": a landmark this close to the picture edge (image heights) counts as missing. Points at the
   * edge or outside are almost always guessed. Applied to every joint with support checks on.
   */
  EDGE: 0.04,
  /**
   * An inferred body line (legs out of view) is capped here, below every hip sag / pike fail limit (0.08 / 0.1):
   * hidden or out-of-frame legs can lower the form score, never reject a rep.
   */
  INFERRED_LINE_CAP: 0.07,

  /** Inferable joints (legs) are used only at or above this detector confidence. Below it they count as hidden. */
  TRUST_CONF: 0.7,
  /** Inferable joints hidden for this many frames in a row bring up the calm clothing tip (about 1 s). */
  HIDDEN_TIP_FRAMES: 20,
  /** A per-frame cheat signal must last this many frames in a row (and be gone this many to clear). */
  LATCH_FRAMES: 4,
  /** A form fault counts only from values that held this many frames in a row (a 1-frame spike never fails a rep). */
  SUSTAIN_FRAMES: 3,
  /** Fault values from inferred joints are multiplied by this: inferred evidence counts for less. */
  INFERRED_WEIGHT: 0.75,
  /** Frames of a rep (and the rest before it) kept for the per-rep checks. */
  MAX_REP_FRAMES: 400,

  /** Standing exercises: shoulder over hip. */
  STANDING: {
    /** Torso within this many degrees of vertical counts as upright. */
    UPRIGHT_DEG: 20,
    /** Upright frames in a row needed before the first rep counts. */
    FRAMES: 10,
    /** At the top (standing between reps), a torso tilted more than this looks like leaning on something. */
    LEAN_DEG: { weak: 25, strong: 35 },
    /** The lean check waits this many frames at the top (coming up, the torso still leans for a moment). */
    SETTLE_FRAMES: 8,
  },

  /** Legs worked out from the hip when knees/ankles are hidden. */
  LEGS: {
    /** Standing hip height above the ankle, per torso length, when it could not be measured (adult average ~1.85). */
    HIP_HEIGHT_PER_TORSO: 1.85,
    /** Knee angle when standing tall (what a hip at its standing height means). */
    KNEE_STANDING: 175,
    /** Knee height above the ankle as a share of the standing hip height (for "hips below knees" without knees). */
    KNEE_HEIGHT_SHARE: 0.42,
    /** Frames looked back for the standing hip height (about 4 s). */
    TOP_FRAMES: 120,
  },

  /** Push-ups (side view in 2D, or any view with 3D world points). */
  PUSHUP: {
    /** Shoulder-to-ankle length per torso length, to place a hidden ankle (adult average ~2.7). */
    BODY_PER_TORSO: 2.7,
    /**
     * The hidden-leg body line is only worked out when the torso is within this many degrees of horizontal (a push-up
     * or plank position; an incline push-up is about 45°). Standing up between sets, it says nothing.
     */
    MAX_TORSO_DEG: 60,
    /** A hidden ankle is placed this far above the floor (toes on the floor), per torso length. */
    ANKLE_ABOVE_FLOOR: 0.15,
    /** Only the frames near lockout (top angle minus this) are used for the knee check. */
    LOCKOUT_ZONE: 15,
    /**
     * Torso (shoulder to hip) angle above horizontal at the top. A full push-up is about 20-25°; from the knees the
     * lever is much shorter and it is about 35-40°. Big hip sag also raises it (and fails the hip-sag check anyway).
     */
    KNEE_TORSO_DEG: { weak: 30, strong: 34 },
    /**
     * A seen knee at the top: its height above the floor (the hands, or the elbows in a forearm plank) as a share of
     * the shoulders' height above it. Straight legs: about 0.35-0.45. Knee on the floor: about 0.05.
     */
    KNEE_ON_FLOOR: 0.2,
    /**
     * STRICT knee check (Dec 2026 feedback: knee push-ups were counted as full ones). Unlike the other cheat checks
     * (tips only, see ENFORCE) this one VOIDS the rep, but only when the legs are GENUINELY in the picture
     * (lowerBodySeen: a confident hip with a knee or ankle in frame and reaching away from it) and the knee itself is
     * seen at TRUST_CONF. Never from invented or inferred legs; in the close / upper-body view it does not run.
     * Measured as above: knee height over the floor (the hands) / shoulder height over it, near lockout.
     * Synthetic geometry: full push-up at the top ~0.4 (side and front at 2 m), knees on the floor ~0.05-0.1.
     */
    KNEE_STRICT: {
      ENFORCE: true,
      /** Below this share the knee is on the floor… */
      DOWN: 0.2,
      /** …and it must rise above this to count as off the floor again (hysteresis: no flicker on the edge). */
      UP: 0.27,
      /** Frames in a row (near lockout, legs genuinely seen) before "knee down" holds, and the same to clear. */
      FRAMES: 6,
      /** A rep is voided only if at least this many of its lockout frames had the knee seen down. */
      MIN_REP_FRAMES: 6,
    },
    /** Hands above the feet by this many torso lengths = hands on something raised (both must be seen). */
    HANDS_RAISED: { weak: 0.35, strong: 0.6 },
    /** A wrist this close to the hip (torso lengths) = a hand on the thigh instead of the floor. */
    HAND_ON_THIGH: 0.35,
    /** How far the shoulders slide over the hands during one rep (torso lengths): rocking / shifting the body. */
    SHIFT: { weak: 0.5, strong: 0.8 },
  },

  /**
   * Posture gate (push-ups): rep attempts are counted only while the person is in a push-up position, so standing,
   * walking in, bending and picking up the phone make no attempts and no "not counted".
   */
  POSITION: {
    /**
     * In position this long before counting starts. ms. Was 1000; with the retroactive first rep (session.ts) a rep
     * already under way when the gate arms still counts, so the wait can be shorter without losing that rep.
     */
    HOLD_MS: 600,
    /** Out of position this long = lost: the rep counter resets (a rep in progress is dropped, not judged). ms. */
    LOST_MS: 500,
    /** Wrists at or below the shoulders: a wrist may be above the shoulder by this share of the arm (picture). */
    WRIST_ABOVE: 0.1,
    /**
     * Head down: the nose may be above the shoulder by at most this share of the shoulder-to-wrist distance.
     * Standing with the arms down it is about 0.4; in a push-up 0.0-0.2.
     */
    HEAD_ABOVE: 0.3,
    /**
     * When the hips are genuinely seen (3D world, or 2D side-on): torso within this many degrees of horizontal.
     * Standing is 90°, a push-up about 20°, an incline push-up about 45°. This is also "head not above the hips".
     */
    TORSO_DEG: 60,
    /** A rep attempt needs at least this much elbow travel from the top. Smaller dips are ignored silently. deg. */
    MIN_RANGE_DEG: 35,
  },

  /**
   * Close mode: the phone lies on the floor about 0.5 m in front of the face and looks up. Only the head and
   * shoulders are in view, so there is no elbow angle; reps are counted from how much bigger the face and shoulders
   * look (closer to the lens) against a baseline taken at the top. Geometry: face 0.6 m above the floor and 0.5 m
   * ahead of the phone at the top (0.78 m away), about 0.15 m above it at the bottom (0.52 m): about 1.5x bigger.
   * Best effort, untuned.
   */
  CLOSE: {
    /** Close when the hips are not seen AND the eyes are at least this far apart (image heights)… */
    EYE_DIST: 0.045,
    /** …or the shoulders at least this wide (image heights). At 2 m they are about 0.15. */
    SHOULDER_WIDTH: 0.3,
    /** Frames in a row to enter close mode, and to leave it (hysteresis: no flicker). */
    ENTER_FRAMES: 10,
    LEAVE_FRAMES: 30,
    /** Baseline: the size must hold within this spread (max-min over median) for BASELINE_FRAMES frames. */
    STABLE: 0.06,
    BASELINE_FRAMES: 20,
    /** ...or, on a slow device (few frames a second), at least this many frames spanning BASELINE_MIN_MS, so the
     *  baseline is ready well before BASELINE_TIMEOUT_MS and slow phones are not told they are too close. */
    BASELINE_MIN_FRAMES: 6,
    BASELINE_MIN_MS: 1000,
    /** Once one size is steady, the other may be up to this noisy (eye distance is a few pixels and jitters) and
     *  still get a baseline, so the count goes on when the shoulders leave the frame at the bottom of a rep. */
    SECOND_STABLE: 0.15,
    /** A size under this fraction of the baseline in one frame is a tracking glitch (a push-up never halves your
     *  face): the frame is skipped instead of being smoothed in. */
    GLITCH_LOW: 0.6,
    /** No stable baseline this long after entering close mode = "move the phone back". ms. */
    BASELINE_TIMEOUT_MS: 4000,
    /** Down: size at least this much bigger than the baseline (0.3 = +30%). */
    DOWN: 0.3,
    /** Up: back within this of the baseline. */
    UP: 0.1,
    /** The nose must also move at least this many eye distances between the top and the bottom (any direction). */
    NOSE_MOVE: 0.3,
    /** At the top, the baseline follows slow drift: this share per frame. */
    DRIFT: 0.02,
  },

  /**
   * Upper-body view (real video 3, Dec 2026): phone about 1 m in front, low, facing the user. Shoulders, arms and
   * head are seen; hips, knees and ankles are not (the model invents them). Counted by the same scale counter as
   * close mode (support/close.ts), from the face / shoulder size AND the shoulders and nose dropping in the picture,
   * against a top baseline. No elbow angle, body line or hip check here. Geometry (arm 0.62 m, phone 1.2 m ahead on the
   * floor, tilted up): shoulders 0.62 m above the floor at the top, 0.40 m at elbows 90°. In the picture they drop
   * about HALF a shoulder width (0.55) and look ~8% bigger; elbows 115° = 0.24, 145° = 0.08. Best effort, synthetic.
   */
  UPPER: {
    /** Frames in a row with the lower body unseen to enter the upper-body view (and CLOSE.LEAVE_FRAMES to leave). */
    ENTER_FRAMES: 10,
    /** Down: shoulders / nose dropped at least this many body scales (shoulder width, or upper arm side-on). */
    DROP_DOWN: 0.2,
    /** Up (back at the top): within this many scales of the baseline. Between UP and DOWN nothing changes. */
    DROP_UP: 0.08,
    /** A one-frame drop jump bigger than this (scales) is a blurred / mis-tracked frame: skipped. */
    DROP_GLITCH: 2.5,
    /** Coarse depth: deep enough if the size grew this much (0.08 = +8%)… */
    DEEP_SCALE: 0.06,
    /** …or the drop reached this many scales. Neither: the rep counts, with a "maybe not deep enough" tip. */
    DEEP_DROP: 0.4,
    /** An attempt shorter than this (left the top -> back at the top) is a glitch, not a push-up: ignored. ms. */
    MIN_ATTEMPT_MS: 350,
    /** In this view the camera problems must last this long to void a rep (strong, sustained evidence only). ms. */
    EPISODE_MS: 1000,
    /** Clearly above the top baseline for this many frames in a row: the baseline was taken low; move it up. */
    REBASE_FRAMES: 5,
    /** "Tracking jumped" only when the jump holds for this many frames (one blurred frame snaps back). */
    JUMP_FRAMES: 3,
    /** Hands seen clearly ABOVE the shoulders by this many scales = not a push-up position (standing near the phone). */
    WRIST_ABOVE: 0.3,
  },

  /**
   * Lower body "in the picture" needs a knee or an ankle at least this many torso lengths (shoulder to hip, in the
   * picture) from the hip. Invented legs are crumpled onto the torso (browser check: knee ~0.2, ankle ~0.55 torsos).
   * Real legs, synthetic front view at 2 m (the most foreshortened): knee 0.54-0.61, ankle 0.94-1.06 torsos;
   * side-on 0.9 and 1.8. The limits sit in between. Margins are thin: check with real recordings.
   */
  LEG_MIN: { knee: 0.4, ankle: 0.75 },
  /**
   * The stick figure draws a hip only this far (or further) from its shoulder: upper arms (HIP_MIN), or shoulder widths
   * when no elbow is seen (HIP_MIN_SW). A real torso is about 1.7 upper arms / 1.3 shoulder widths long.
   */
  HIP_MIN: 1.0,
  HIP_MIN_SW: 0.8,

  /**
   * Angle-counted reps on the web (push-up family, squat, lunge: support checks on). Real feedback (Dec 2026, after
   * #31): every camera exercise counted too few reps and started late. Synthetic repro (tests/counting-report.ts):
   *   - a rep only ended at the fixed lockout angle (push-up 150°, squat 160°): reps that came back to 147° / 156°
   *     (soft elbows, fast reps, smoothing lag) were merged into the next one: 1-2 of 10 counted;
   *   - after a reset the counter waited for that same fixed angle before it could count again;
   *   - one mis-tracked frame voided the rep ("Tracking jumped");
   *   - squats: the standing gate armed only after the first rep, so the first rep was lost.
   */
  REP: {
    /**
     * A rep also ends when the angle has come back up by RETURN_FRAC of the rep's OWN excursion (top before the rep ->
     * its lowest point) and is at least at the attempt's start angle, then turns down again or stops rising for
     * STALL_MS. Reaching the full lockout angle still ends it at once.
     */
    RETURN_FRAC: 0.7,
    STALL_MS: 250,
    /** Waiting for the top (start of the set, after a reset): accepted this many degrees below the lockout angle (never below start + H/2). */
    ARM_SLACK_DEG: 10,
    /**
     * A rep that ended by the RETURN_FRAC rule without reaching the lockout angle: 'tip' = counted with the lockout tip
     * (default), 'reject' = not counted (the old strict rule). Depth rules are unchanged: a rep that reaches the
     * exercise's counting depth counts, between it and full depth it counts with a tip (as squats already did).
     */
    PARTIAL: 'tip' as 'tip' | 'reject',
    /** The lockout tip costs this much form score. */
    PARTIAL_PENALTY: 0.25,
    /** "Tracking jumped" needs the jump to hold this many frames (one blurred frame that snaps back is not a jump). */
    JUMP_FRAMES: 3,
  },

  /** Normal (whole-body) view: an attempt shorter than this is a tracking spike, not a push-up. ms. */
  MIN_ATTEMPT_MS: 300,

  /** Plank on the forearms. */
  PLANK: {
    /**
     * Torso angle above horizontal when the knees are hidden. A forearm plank is about 10-12°; on the knees about
     * 17°, but a sagging plank looks the same from shoulders and hips alone, so 17° is only a tip and the rep is
     * voided only past `strong`. (Straight-arm planks use PUSHUP.KNEE_TORSO_DEG.)
     */
    KNEE_TORSO_DEG: { weak: 15, strong: 19 },
  },

  /**
   * Bouncing out of the bottom: the main angle moves fast into the bottom AND fast out of it with almost no time
   * there. Hard to tell from a fast honest rep at phone frame rates, so it is mostly a tip.
   */
  BOUNCE: {
    /** Speed is measured over this window on each side of the bottom. ms. */
    WINDOW_MS: 150,
    /** Time within DWELL_DEG of the bottom angle below this = no pause at the bottom. ms. */
    DWELL_MS: 70,
    DWELL_DEG: 5,
    /** deg/s on BOTH sides of the bottom. */
    SPEED: { weak: 220, strong: 400 },
  },

  /**
   * Squat COUNTING from the side and the front (support/squat.ts). Dec 2026 feedback: side squats were miscounted
   * (double counts, counts while standing still or when the phone shook) and front squats counted nothing.
   * Synthetic geometry (thigh 0.45 m, shin 0.45 m, torso 0.5 m): knee 145° = thigh about 25° from vertical,
   * 120° = about 42°, 90° = about 63°; hips at knee level ("parallel") is about knee 55-70° on real people.
   */
  SQUAT_COUNT: {
    /**
     * A squat counts when the knee angle gets to this or lower: about a half squat (thighs halfway to parallel).
     * Shallower attempts are "not counted: not deep enough". Below parallel is FULL depth; between the two the rep
     * counts with a tip (fault hip_below_knee is a tip only). deg.
     */
    MIN_KNEE_DEG: 120,
    /** Down and back up in less than this is a tracking spike or a shaking phone, not a squat. ms. */
    MIN_ATTEMPT_MS: 600,
    /** Frames looked back for the highest hip position (standing). About 4 s. */
    TOP_FRAMES: 120,
    /** Standing tall = hips within this many torso lengths of their highest point (and an upright torso). */
    STAND_BAND: 0.08,
    /** Standing frames needed before the baseline exists (about half a second), and the most kept (newest win). */
    BASE_FRAMES: 10,
    BASE_FRAMES_MAX: 60,
    /** Frames in a row before the view badge changes between front and side (no flicker when turning). */
    VIEW_FRAMES: 8,
    /** A thigh or shin shorter than this (torso lengths, standing) is too foreshortened to measure from. */
    MIN_SEGMENT: 0.3,
    /** Shin hidden: it leans this share of the thigh's angle (real squats: shin ~30-40°, thigh ~90° at parallel). */
    SHIN_SHARE: 0.43,
    /** 2D side angle and 3D world angle within this many degrees: averaged; further apart: the picture wins. */
    CROSS_DEG: 20,
    /** Knees hidden: the hip drop is the median of this many frames (a shaking phone flips faster than a squat). */
    SHAKE_MEDIAN: 7,
    /**
     * Knees hidden: hip drops smaller than this share of the standing hip height are ignored (a shaking phone moves
     * the picture about 0.1 torso; a squat to knee 120° drops the hips about 0.1 of their height, to 90° about 0.3).
     */
    DEADBAND: 0.07,
    /** Knees hidden: "hips vs knees" is a guess, so it is moved this much toward "deep enough" (a tip only when clear). */
    HIDDEN_DEPTH_DOUBT: 0.2,
    /** When the signal changes (knees disappear, view turns) the jump fades by this factor per frame. */
    SWITCH_DECAY: 0.85,
    /**
     * Walking (posture gate lost): hips sliding sideways faster than SPEED torso lengths per second, or the shoulders
     * growing / shrinking faster than GROW per second (walking toward / away from the phone), over MS.
     * A side squat moves the hips back about 0.6 torso/s; walking is 2-3.
     */
    WALK: { MS: 300, SPEED: 1.5, GROW: 0.6 },
  },

  /**
   * Pull-ups (web app, support checks on; counted by support/cycle.ts) from ANY camera angle: front, back, side, phone
   * on the floor looking up, tilted, on its side, close, wrists out of the picture.
   * Real phone video (Dec 2026, phone on the floor ~1 m away looking up, hands cut off at the top): 0 reps counted,
   * because the start gate needed the wrists. Now nothing needs the wrists.
   * Unit: SW = shoulder widths, measured along the body's up axis so a tilted phone does not shrink the movement
   * (the upper arm's on-screen length along that axis at the start position / UA_PER_SW).
   * "Progress" = 0 at the start position (the baseline), 1 = the target. Synthetic data only (tests/pullup-any-angle.test.ts).
   */
  PULLUP: {
    /** In the start posture this long before attempts can count (the position gate). Out of it LOST ms = dropped. ms. */
    HANG_HOLD_MS: 700,
    HANG_LOST_MS: 500,
    /** The start position held still this long sets the baseline (median of these frames). ms. */
    CAL_MS: 700,
    /** "Still" while setting the baseline: shoulders within this (SW) of their median, the elbow direction within STEADY_ARM (upper arms). */
    STEADY_POS: 0.25,
    STEADY_ARM: 0.35,
    /** Share of the frames that must be near the median to count as held still (tracking glitches are allowed). */
    STEADY_SHARE: 0.8,
    /**
     * Start posture, whatever the camera's tilt or roll: the elbows point the same way as the head from the
     * shoulders (arms up), cosine above this. No nose: the elbows point away from the hips. Neither: elbows above the
     * shoulders in the picture.
     */
    POSTURE_COS: 0.3,
    /** Upper arm / shoulder width, when the frame has no 3D world landmarks (with them: the person's own ratio, clamped). */
    UA_PER_SW: 0.8,
    UA_PER_SW_MIN: 0.6,
    UA_PER_SW_MAX: 1.1,
    /** Shoulders-to-nose / shoulder width, for the unit when the elbows are not seen. */
    NOSE_PER_SW: 0.65,
    /** Target: the shoulders rise this far (SW) from the dead hang (chin just over the bar is about 1 SW; 0.8 leaves room for tracking error). */
    TOP: 0.8,
    /**
     * Arm signal (needs the elbows, not the wrists): elbow height above the shoulders along the up axis, against the
     * same at the start (1 at the hang). At the target the elbows are down at about shoulder level: ARM_TARGET.
     */
    ARM_TARGET: 0.25,
    /**
     * The shoulder rise sets the depth; the arms only have to agree. Progress needs the arm signal at ARM_SHARE of its
     * target (how far the elbows come down at the top differs a lot with grip and view; a jump with straight arms
     * gives none).
     */
    ARM_SHARE: 0.45,
    /** With the wrists seen (not at the picture edge): 3D shoulder-to-wrist / arm length at the top. */
    REACH_TOP: 0.45,
    /** Dropped off the bar: shoulders this far (SW) below the hang baseline. */
    OFF_DROP: 0.6,
    /**
     * Shoulder movement and arm movement disagree by this much progress (jumped up with straight arms, walking with
     * the arms down, the phone slid): not an exercise movement. Out of position.
     */
    OFF_GAP: 0.9,
    /**
     * The shoulders (median of a few frames) moved faster than this (SW per second, over JOLT_WINDOW_MS): the phone was
     * moved or knocked, or a tracking jump. The baseline is set again.
     */
    JOLT_SPEED: 8,
    JOLT_WINDOW_MS: 200,
    /** Wrists seen and moved more than this (SW) from where they settled: getting on or off, re-gripping. */
    HAND_SNAP: 0.7,
    STILL_FRAMES: 5,
    /**
     * Dominant motion axis: principal axis of the shoulders' movement over the last AXIS_FRAMES frames, used when it
     * spreads at least AXIS_MIN (SW), is AXIS_RATIO times longer than wide and within AXIS_MAX_DEG of the start
     * posture's up direction. Updated only between attempts.
     */
    AXIS_FRAMES: 150,
    AXIS_MIN: 0.2,
    AXIS_RATIO: 3,
    AXIS_MAX_DEG: 40,
    /** A point closer than this to the picture edge (picture heights) is not trusted (a cut-off wrist guessed at the edge). */
    EDGE: 0.01,
    /** Facing the phone (or the back): 2D shoulder width / SW above this. */
    FRONT_WIDTH: 0.5,
    /** Frames the target must be seen in one attempt to count as reached. */
    FULL_FRAMES: 2,
    /** An attempt starts when progress passes this; back at the start = below REST (within about 25% of the range). */
    START: 0.35,
    REST: 0.25,
    /** On the way down, a drop of at least this much progress then a new pull = the next attempt (smaller = wobble). */
    RETURN_DROP: 0.35,
    /** Arms straight at the hang (only when the wrists are seen; else not judged): elbow angle at least this. deg. */
    LOCK_ELBOW: 150,
    /** Frames a new state must hold before the counter believes it (start, top, rest). */
    HOLD_FRAMES: 3,
    /**
     * Median filter length on each signal, then an EMA with this weight on the newest value. EMA 1 = off: the counter
     * runs a 1 Euro filter on the progress instead (TRACK.EURO_*), so median -> 1 Euro, with no extra lag (was 0.5).
     */
    MEDIAN: 5,
    EMA: 1,
    /** Hips (or shoulders when the hips are not seen) moving sideways more than this (SW, over the rep) = swinging: a tip only. */
    SWING: 0.75,
    SWING_SCORE: 0.8,
    /** An attempt shorter than this that never reached the target is a tracking spike, not a pull-up. ms. */
    MIN_ATTEMPT_MS: 700,
    /**
     * READY (after the baseline is set, which already took CAL_MS still): progress near 0 (READY_ZONE, slowly
     * averaged) and steady (moving less than STEADY, sideways less than STEADY_SWING SW) for READY_MS. Arms do not
     * need to be straight. LOCK_PROGRESS: arms not measurable, but this close to the start counts as back down.
     */
    READY_MS: 300,
    READY_ZONE: 0.25,
    STEADY: 0.25,
    STEADY_SWING: 0.5,
    LOCK_PROGRESS: 0.1,
    /** "Not counted" only past FAIL_MIN of the way (smaller = silent); a fail within MERGE_MS of the last one is merged. */
    FAIL_MIN: 0.6,
    MERGE_MS: 1500,
    /** Debug trace: frames kept (shown with ?debug=1 and saved in the landmarks file). */
    TRACE_FRAMES: 300,
  },

  /**
   * Dips (web app, support checks on; support/cycle.ts), from any camera angle, wrists not needed. Same units and
   * method as pull-ups: progress = shoulder drop along the body's up axis (SW) and the elbows rising to shoulder level.
   * 1 = shoulders at about elbow level (elbow about 90°).
   */
  DIP: {
    SUPPORT_HOLD_MS: 700,
    SUPPORT_LOST_MS: 500,
    CAL_MS: 700,
    STEADY_POS: 0.25,
    STEADY_ARM: 0.35,
    /** Share of the frames that must be near the median to count as held still (tracking glitches are allowed). */
    STEADY_SHARE: 0.8,
    /** Start posture: the elbows point away from the head (arms down, supporting), cosine below -POSTURE_COS. */
    POSTURE_COS: 0.3,
    UA_PER_SW: 0.8,
    UA_PER_SW_MIN: 0.6,
    UA_PER_SW_MAX: 1.1,
    NOSE_PER_SW: 0.65,
    /** Full depth: the shoulders drop this far (SW) from the top. */
    TOP: 0.72,
    /** Arm signal: the elbows' depth below the shoulders against the same at the top; at full depth about this. */
    ARM_TARGET: 0.25,
    /**
     * Without 3D landmarks the arms set the depth and the shoulder drop only has to agree, at ARM_SHARE of TOP: from the
     * side the shoulders drop and move forward, so their drop along "up" reads short.
     */
    ARM_SHARE: 0.6,
    /**
     * With 3D landmarks: the cosine between the upper arm now and at the start (hanging straight down) at the target
     * depth. Upper arm about level with the floor (shoulders at elbow height) is about 0.25.
     */
    ARM3_TARGET: 0.25,
    /** With the wrists seen: elbow angle at the top and at full depth, to turn it into progress. deg. */
    TOP_ELBOW: 165,
    FULL_ELBOW: 95,
    /** Pull-ups only (dips: getting off is caught by OFF_GAP). */
    OFF_DROP: 99,
    OFF_GAP: 0.9,
    JOLT_SPEED: 8,
    JOLT_WINDOW_MS: 200,
    HAND_SNAP: 0.5,
    STILL_FRAMES: 5,
    AXIS_FRAMES: 150,
    AXIS_MIN: 0.2,
    AXIS_RATIO: 3,
    AXIS_MAX_DEG: 40,
    EDGE: 0.01,
    FRONT_WIDTH: 0.5,
    /**
     * Below this share of full depth the dip is NOT counted ("Go lower"; below FAIL_MIN it is silent); between
     * MIN_DEPTH and 1 it counts with a "partial" tip (the gray zone).
     */
    MIN_DEPTH: 0.9,
    START: 0.3,
    REST: 0.25,
    RETURN_DROP: 0.35,
    LOCK_ELBOW: 150,
    HOLD_FRAMES: 3,
    MEDIAN: 5,
    EMA: 1,
    FULL_FRAMES: 2,
    MIN_ATTEMPT_MS: 700,
    READY_MS: 300,
    READY_ZONE: 0.22,
    STEADY: 0.25,
    STEADY_SWING: 0.5,
    LOCK_PROGRESS: 0.1,
    FAIL_MIN: 0.6,
    MERGE_MS: 1500,
    TRACE_FRAMES: 300,
  },

  /**
   * Pull-up / dip tracking and the counting session (support/track.ts, support/cycle.ts). Real phone video after PR #29:
   * shallow back-to-back pull-ups merged into one, and a person walking past the phone made a phantom attempt.
   * L = torso length in the picture (see createBodyScale). SYNTHETIC tuning only so far.
   */
  TRACK: {
    /** Joint visibility hysteresis: admitted at or above VIS_ADMIT, dropped below VIS_DROP. */
    VIS_ADMIT: 0.6,
    VIS_DROP: 0.4,
    /** Within this share of the picture's edge (or outside it) a landmark is the detector's guess, not seen. */
    EDGE_FRAC: 0.02,
    /** Running median of this many frames for L; a frame changing L by more than L_REJECT is not added. */
    L_FRAMES: 30,
    L_REJECT: 0.3,
    /** Hips lost before L exists: shoulder width x this (torso length is about 1.4 shoulder widths)... */
    TORSO_PER_SW: 1.4,
    /** ...or the upper arm x this (torso 0.5 m, upper arm 0.3 m), whichever is larger (side-on the width is near 0). */
    TORSO_PER_UA: 1.67,
    /** L must be within this range (picture heights) to arm: not a speck in the distance, not a body over the lens. */
    L_MIN: 0.05,
    L_MAX: 0.9,
    /** Identity switch / glitch: torso or shoulder width changing by more than this in one frame... */
    GLITCH_SCALE: 0.35,
    /** ...or a key joint jumping more than this x L in one frame (one frame = GLITCH_FRAME_MS; slower frames allow more). */
    GLITCH_JUMP: 0.3,
    GLITCH_FRAME_MS: 66,
    /** The glitch check compares with the median of this many earlier frames (and needs 2 frames in a row). */
    GLITCH_REF: 5,
    /** ARMED: the start posture, shoulders admitted, L in range and drift under ARM_DRIFT (x L) for ARM_MS. */
    ARM_MS: 700,
    ARM_DRIFT: 0.25,
    /** Drift is measured on the median of this many frames' anchor points (one noisy frame is not a step). */
    DRIFT_MEDIAN: 5,
    /** After a PAUSE (tracking lost), the hang / support must be held this long again. */
    REARM_MS: 500,
    /** Tracking loss tiers: up to HOLD_GAP_MS hold the last value; up to FREEZE_MS freeze the cycle; then PAUSED. */
    HOLD_GAP_MS: 300,
    FREEZE_MS: 1500,
    /**
     * Not a rep, dropped silently (a tracker sliding onto someone walking past, the synthetic repro of the real phantom):
     * the motion axis turning more than AXIS_JUMP_DEG from where it was at READY; the shoulders travelling sideways
     * more than SIDE_MIN x L AND more than SIDE_RATIO x their travel along the axis; or, after a freeze, the body back
     * more than RESUME_JUMP x L away or RESUME_SCALE bigger / smaller than before the gap; or, during an attempt, the
     * body's own size (median of a few frames) more than SCALE_DRIFT away from L (someone nearer the lens). The sideways
     * rule is for pull-ups only: in a dip the shoulders really do travel forward about as much as down.
     */
    AXIS_JUMP_DEG: 10,
    SIDE_MIN: 0.35,
    SIDE_RATIO: 1.0,
    RESUME_JUMP: 0.5,
    RESUME_SCALE: 0.3,
    SCALE_DRIFT: 0.3,
    /** Rest level: the REST_PCT percentile of slow samples (|speed| < REST_SPEED progress/s) over REST_WINDOW_MS. */
    REST_PCT: 0.2,
    REST_SPEED: 0.6,
    REST_WINDOW_MS: 15000,
    REST_MIN: 10,
    REST_LO: -0.25,
    REST_HI: 0.5,
    /** 1 Euro filter on the progress signal (after the model's median): min cutoff Hz, beta in torso lengths / s. */
    EURO_MIN_CUTOFF: 1,
    EURO_BETA: 4,
    /**
     * STRICT return (the #28 rule): an attempt ends only back near the rest level with straight arms. Off by default:
     * GENEROUS return ends it when the signal falls to RETURN_FRAC of this cycle's own peak, so back-to-back shallow
     * reps count one by one without a full re-lock. The next attempt needs a rise of NEXT_RISE above the low point.
     */
    RETURN_STRICT: false,
    RETURN_FRAC: 0.5,
    NEXT_RISE: 0.2,
    /**
     * Range-based pull-ups (the bar and wrists out of the picture, chin-over-bar can't be seen): R_ref is the expected
     * full range, seeded with RANGE_PRIOR torso lengths and then an EMA (RANGE_EMA) of counted peaks, kept between
     * RANGE_MIN and RANGE_MAX (a run of partial reps cannot drag it down). Counted at COUNT_FRAC of R_ref and always at
     * least COUNT_MIN torso lengths; below NOISE silent; in between one merged "partial" tip.
     */
    RANGE_PRIOR: 0.65,
    RANGE_EMA: 0.25,
    RANGE_MIN: 0.45,
    RANGE_MAX: 1.0,
    COUNT_FRAC: 0.4,
    COUNT_MIN: 0.15,
    NOISE: 0.12,
    /** A cycle counts as range-based when the wrists were unseen in at least this share of its frames. */
    RANGE_SHARE: 0.5,
    /**
     * Range-based pull-ups: the arms must agree. When the elbows are seen, the arm signal (shoulder-to-elbow along the
     * body axis) at its most must be at least this share of the attempt's travel. A phone moved or bumped shifts the
     * whole body in the picture (the shoulders "travel") but the arms do not bend. Measured synthetic: real full and
     * half pulls 0.6+, phone moved 0.13.
     */
    ARM_AGREE: 0.3,
    /**
     * Backlit / dark scenes (a silhouette, Dec 2026 real video): MediaPipe still finds the arms but at visibility
     * ~0.3–0.6, flickering, so a joint rarely stays admitted at VIS_ADMIT and the gate never passed. "Relaxed" = the
     * lighting check says backlit or too dark, or the shoulders' and elbows' own visibility over LOW_VIS_MS has a median
     * under LOW_VIS (but at least LOW_VIS_MIN: below that nobody is really seen). Then, for the shoulders, elbows and
     * wrists only, joints are admitted at RELAX_VIS_ADMIT and dropped under RELAX_VIS_DROP, and the start posture must
     * hold RELAX_ARM_MS instead of ARM_MS. The walking / drift, identity and tracking-loss checks are NEVER relaxed.
     */
    LOW_VIS: 0.6,
    LOW_VIS_MIN: 0.25,
    LOW_VIS_MS: 1000,
    RELAX_VIS_ADMIT: 0.4,
    RELAX_VIS_DROP: 0.3,
    RELAX_ARM_MS: 1000,
    /**
     * A silhouette's arms flicker (the figure jumps between arms, a trapezoid, a line), so the start posture is flipped
     * frame by frame. Relaxed only: the posture counts as held when at least POSTURE_SHARE of the frames over
     * POSTURE_VOTE_MS say so. Always: the baseline wait survives up to POSE_MISS_FRAMES posture misses in a row.
     */
    POSTURE_VOTE_MS: 600,
    POSTURE_SHARE: 0.6,
    POSE_MISS_FRAMES: 3,
    /**
     * The reason shown while not armed is the most frequent one over REASON_MS (one at a time, no flicker between
     * reasons every frame).
     */
    REASON_MS: 1000,
    /**
     * "I'm hanging, start counting" is offered after MANUAL_AFTER_MS with the body seen but not armed. Pressing it
     * waives the start-posture and steady-time checks only; it still arms only on a frame with a shoulder seen, the
     * body scale in range and the drift under ARM_DRIFT (so someone walking past cannot be armed), and every identity /
     * tracking-loss check stays on.
     */
    MANUAL_AFTER_MS: 5000,
  },
  /**
   * Lighting check (web, every SAMPLE_MS from a SAMPLE_PX wide grey copy of the video frame; support/light.ts). The
   * person's box (from the landmarks) against the ring around it: backlit when the ring's bright part (its BRIGHT_PCT
   * percentile) is at least BACKLIT_BG and the person's mean is at most BACKLIT_RATIO of it. Too dark when the whole
   * frame's mean luminance is under DARK_MEAN. Luminance 0..1. A state turns on after ON_SAMPLES samples in a row and off
   * after OFF_SAMPLES (so the tip is shown once, not toggled). The lighting tip is the gate's reason for TIP_MS after
   * the light turns bad, then the next reason (arms, moving...) is shown: a window that cannot be moved must not hide
   * what else is wrong. It comes back only after the light was fine and turned bad again.
   * Shadow lift (only fed to the pose model, never shown): out = in^LIFT_GAMMA, then contrast x LIFT_CONTRAST about 0.5.
   */
  LIGHT: {
    SAMPLE_MS: 500,
    SAMPLE_PX: 96,
    BOX_PAD: 0.15,
    RING: 0.5,
    BRIGHT_PCT: 0.9,
    BACKLIT_BG: 0.55,
    BACKLIT_RATIO: 0.4,
    DARK_MEAN: 0.15,
    ON_SAMPLES: 2,
    OFF_SAMPLES: 4,
    LIFT_GAMMA: 0.55,
    LIFT_CONTRAST: 1.15,
    TIP_MS: 4000,
  },
  /**
   * Steadier skeleton (#33, real feedback: "the stick figure jitters and does not stay on the body"). Every landmark
   * (picture x, y, z and world x, y, z) goes through a median of 3 frames, then a 1 Euro filter per coordinate on real
   * timestamps, before counting AND drawing (support/steady.ts). Synthetic data only.
   */
  STEADY: {
    /** Median of this many frames before the 1 Euro filter (one wild frame never gets through). */
    MEDIAN: 3,
    /** ...used as a spike guard: a coordinate further than this from that median is replaced by it (picture heights / metres). */
    SPIKE: 0.04,
    WORLD_SPIKE: 0.12,
    /**
     * 1 Euro, picture coordinates (picture heights): cutoff = MIN_CUTOFF + BETA x speed (picture heights / s).
     * Asked to start at 1.0 / 0.3. Measured on synthetic points (README): 1.0 / 0.3 leaves 29% of the jitter when still
     * but loses 8% of a fast rep's depth and peaks 133 ms late (shallow valid push-ups stopped counting); 1.5 / 10
     * leaves 37% of the jitter when still and keeps 99% of the depth. BETA 30 (same stillness): shallow push-ups at
     * 96° (limit 100°) lose about 1° of depth through the filter instead of 1.5-2° (README sweep).
     */
    MIN_CUTOFF: 1.5,
    BETA: 30,
    /** World coordinates (metres): the same filter, speed in m/s. */
    WORLD_MIN_CUTOFF: 1.5,
    WORLD_BETA: 6,
    /** Derivative cutoff, Hz. */
    D_CUTOFF: 1.0,
    /** Below this visibility a joint is smoothed harder: its cutoff x LOW_VIS_CUT. */
    LOW_VIS: 0.6,
    LOW_VIS_CUT: 0.5,
    /** A joint is "seen" at or above this (the referee's own minimum). Below it, or missing: held. */
    SEEN: 0.5,
    /** A lost joint keeps its last good place this long, its visibility fading toward SEEN (not past it). ms. */
    HOLD_MS: 300,
    /**
     * Bone lengths (upper arm, forearm, thigh, shin; world metres when there are world points, else picture heights
     * per torso): a running estimate from frames where both ends are seen at HIGH_VIS or better. A frame whose length
     * is off by more than BONE_TOL of the estimate (picture: only LONGER, as a limb pointing at the camera looks
     * short) makes the far joint unreliable for that frame: it is held, not passed through.
     */
    HIGH_VIS: 0.8,
    BONE_TOL: 0.35,
    /** Frames of a bone needed before its estimate is used; share of a new length taken into the estimate. */
    BONE_MIN_FRAMES: 10,
    BONE_RATE: 0.05,
  },
  /**
   * Not sticking to objects (#33, real feedback: the figure moved onto a fridge or a table and stayed there).
   * support/person.ts. Synthetic data only.
   */
  PERSON: {
    /** Poses the model is asked for (web). 2 = a fridge or a second person cannot take the only slot. 1 = old way. */
    NUM_POSES: 2,
    /** Plausibility score 0..1 under this = a bad frame; BAD_FRAMES bad frames in a row = "not a person". */
    MIN_SCORE: 0.5,
    BAD_FRAMES: 10,
    /**
     * World bone lengths a person has, metres (MediaPipe world points). The low ends are very loose on purpose: in
     * Chromium a real person's photo gave upper arm 0.17-0.20, forearm 0.14-0.16 and thigh 0.11-0.13 (a limb toward
     * the camera comes out short). Too long, and left/right too different (SYMMETRY), are what an object gives.
     */
    BONES_M: { upper_arm: [0.08, 0.45], forearm: [0.07, 0.42], thigh: [0.08, 0.65], shin: [0.08, 0.62], torso: [0.2, 0.8], shoulders: [0.12, 0.6] },
    /** Left vs right of a world bone: longer / shorter above this = not a body. */
    SYMMETRY: 1.6,
    /** Picture, per torso length: a bone longer than this is not a person's (a limb pointing at the camera is shorter). */
    BONE_MAX_PER_TORSO: { upper_arm: 1.0, forearm: 0.95, thigh: 1.4, shin: 1.4 },
    /** Torso length in the picture, picture heights: smaller is a speck, bigger is not a whole body. */
    TORSO_MIN: 0.03,
    TORSO_MAX: 0.85,
    /** Shoulder width / torso length (picture) above this: not a torso (side-on it is near 0, which is fine). */
    WIDTH_PER_TORSO_MAX: 1.6,
    /** A knee bent this many degrees the wrong way (against the toes): not a leg. */
    KNEE_BACK_DEG: 25,
    /** Share of the key joints seen at 0.5 or better; under this the "pose" is the model guessing. */
    SEEN_SHARE: 0.35,
    /** Lock: one frame moving the body centre more than JUMP torso lengths, or its size by SCALE, is not the person. */
    JUMP: 0.9,
    SCALE: 1.5,
    /**
     * Lock layer, frame to frame (close-camera research notes, UNTESTED starting values): the body centre may move at
     * most STEP_JUMP torso lengths per frame (counted at 30 fps, at most STEP_FRAMES frames for a gap), the size may
     * change at most STEP_SCALE per frame, and at least MIN_CORE of the 12 core joints must be seen (0.5).
     */
    STEP_JUMP: 0.25,
    STEP_SCALE: 1.22,
    STEP_FRAMES: 4,
    MIN_CORE: 5,
    /** This many frames rejected in a row while locked: re-seed (fresh full-picture detection, smoothing dropped). */
    RESEED_FRAMES: 6,
    /** Two poses whose torso centres are within this many torso lengths are the same person (countPeople). UNTESTED. */
    SAME_PERSON: 1.0,
    /** Lock: rejected (or nobody) this long = "lost": nothing counts, the screen says so. ms. */
    LOST_MS: 800,
    /** Lost: a plausible pose within REACQUIRE torso lengths of the last place (and size within SCALE) for REACQUIRE_MS is the person again. */
    REACQUIRE: 2.0,
    REACQUIRE_MS: 300,
    /** Lost longer than this: the lock is let go; the next person to arm is locked. ms. */
    RELEASE_MS: 6000,
    /** The lock follows the person: share of each accepted frame's centre and size taken in. */
    FOLLOW: 0.3,
    /** Web: a full re-detection (IMAGE mode) every REDETECT_MS, and when "not a person" or "lost" for REDETECT_BAD_MS. */
    REDETECT_MS: 2500,
    REDETECT_BAD_MS: 500,
    /** The "keep objects out of the picture" tip: after this many lost / not-a-person episodes in a set (shown once). */
    TIP_AFTER: 2,
  },
  /**
   * Lunges (#33, real feedback: "lunges not counted, leg movement not understood"). support/lunge.ts turns each frame
   * into one "lunge angle" for the rep counter (180 standing, ~90 at full depth) from the HIP HEIGHT ABOVE THE FEET
   * against standing: 3D world points (metres, hip-centred, so walking across the picture changes nothing) or the
   * picture (hip-to-ankle height per torso length). Front and rear knee angles and the stride are judged per rep.
   * Synthetic data only.
   */
  LUNGE: {
    /**
     * Hip height drop (share of standing hip height above the feet) that maps to the lunge angle 90. A lunge with the
     * rear knee near the floor (knees ~90°) drops the hips about half their standing height.
     */
    FULL_DROP: 0.5,
    /** Drop that still counts as the top: feet a stride apart with straight legs lowers the hips about 0.1. */
    STANCE_DROP: 0.1,
    /** Knee angles (front / rear, which leg leads) are read only below this lunge angle. */
    KNEES_BELOW: 140,
    /** Only one knee seen: lower than this (per standing hip height, down the body axis) = the rear leg. */
    FRONT_KNEE_DOWN: 0.3,
    /** Angle scale: 180 - 90 x drop / FULL_DROP. Counter levels (degrees of that angle): see reverse_lunge.ts. */
    /** Standing baseline: frames upright with the hips at their highest (median), refreshed between reps. */
    BASE_FRAMES: 8,
    STAND_BAND: 0.04,
    TOP_FRAMES: 90,
    /** A rep's stride (ankles apart along the floor, per standing hip height) at the bottom must reach this... */
    MIN_STRIDE: 0.35,
    /** ...front knee (the higher knee) bent at least to this at the bottom when it can be measured (tip above WARN). */
    FRONT_KNEE_FAIL: 135,
    FRONT_KNEE_WARN: 110,
    /** Rear knee bent to this or lower = a deep lunge (tip above). */
    REAR_KNEE_WARN: 120,
    /** Below this lunge angle a rep counts; between DEPTH_WARN and DEPTH_FAIL it counts with a "go lower" tip. */
    DEPTH_FAIL: 115,
    DEPTH_WARN: 100,
    /**
     * Shortest attempt (below the top -> back), ms. Timed only while the hips are clearly down (the step out and in is
     * inside STANCE_DROP), so a brisk 1 s lunge spends about 650 ms here; a phantom is kept out by depth and stride.
     */
    MIN_ATTEMPT_MS: 450,
  },
  /**
   * Left / right labels kept consistent over time (support/chirality.ts). A detector looking at a BACK often labels the
   * body as if it faced the camera, and can flip one pair (both elbows, both wrists) or the whole body between frames.
   * Each pair is matched to where its two joints were last seen; swapped wins only when clearly nearer.
   */
  CHIRALITY: {
    /** Swap a pair only when the swapped match costs under this share of the kept match. */
    SWAP_RATIO: 0.5,
    /** The two joints of a pair closer together than this (picture heights) cannot be told apart: kept (side-on). */
    MIN_APART: 0.02,
    /** A joint's last place is remembered this long, ms. */
    MEMORY_MS: 600,
    /** Seen = visibility at least this. */
    SEEN: 0.3,
  },
  /**
   * Pull-ups with the phone BEHIND the user, low, tilted up (synthetic only, tests/pullup-back-low.test.ts). Seen from
   * behind the counter always counts by the person's own range (never chin over bar); see RANGE_BACK_LABEL.
   */
  BACK: {
    /** Camera pitch (degrees up from level, motion sensor else the hanging upper arm in 3D) at or over this = "low camera". */
    LOW_PITCH_DEG: 15,
  },
  /**
   * The drawn skeleton (support/overlay.ts): its own filter, separate from the counting one. UNTESTED starting values
   * from the close-camera research notes.
   */
  OVERLAY: {
    /** 1 Euro for drawing: min cutoff (Hz; the counting filters use 0.5-1) and speed coefficient. */
    MIN_CUT: 2.0,
    BETA: 0.6,
    /** No pose: hold the last figure this long, then fade out over FADE_MS. ms. */
    HOLD_MS: 400,
    FADE_MS: 500,
    /** While held, move on at the last speed for at most EXTRAP_MS, damped by EXTRAP_DAMP. */
    EXTRAP_MS: 70,
    EXTRAP_DAMP: 0.5,
    /** Back after a gap longer than this: the filter starts over at the new place. ms. */
    RESET_GAP_MS: 300,
    /** Joints under this visibility are drawn as dashed ghost lines. */
    GHOST_VIS: 0.5,
  },
  /**
   * Camera coach (support/coach.ts): which body parts the camera sees and the one message to fix it. UNTESTED starting
   * values from the close-camera research notes. Never changes what is counted.
   */
  COACH: {
    /** A joint becomes ok at this visibility and stays ok down to DROP. */
    ADMIT: 0.6,
    DROP: 0.4,
    /** Something is in view at all when a joint reaches this visibility. */
    PRESENT: 0.3,
    /** A joint closer than this share of the picture to a border is "cut" at that border. */
    EDGE: 0.03,
    /** More ok/not-ok changes than this within 1 s = flickering = not ok. */
    MAX_FLIPS_PER_S: 3,
    /** Seen after this long ok; lost after this long not ok. ms. */
    SEEN_MS: 1000,
    LOST_MS: 500,
    /** A message is shown at least this long, and the same one again at most once per REPEAT_MS. ms. */
    HOLD_MS: 2000,
    REPEAT_MS: 8000,
    /** Not ok this long: offer the approximate count / counting by hand; the manual start button grows. ms. */
    APPROX_AFTER_MS: 10000,
    MANUAL_BIG_AFTER_MS: 5000,
    /** Front / side / back label: a new label must hold this long. ms. */
    VIEW_HOLD_MS: 1000,
    /** Torso (shoulders to hips) shorter than this share of the picture height = too far. */
    FAR_TORSO: 0.1,
    /** Phone tilted more than this (degrees, motion sensor) = "tilt the phone" (a guess; pull-ups from the floor need ~30). */
    MAX_PITCH_DEG: 45,
  },
  /**
   * Lunges with the phone CLOSE (0.5-1.5 m, feet and often knees out of the picture): counted by how far the shoulders
   * and hips come down, per torso length L (support/torso-drop.ts). ALL VALUES ARE UNTESTED STARTING VALUES from the
   * close-camera research notes, checked on synthetic stick bodies only (tests/lunge-close.test.ts).
   */
  TORSO_DROP: {
    /** Standing still this long (hips moving under STILL_L_PER_S) sets L and the standing height. ms. */
    DWELL_MS: 1000,
    STILL_L_PER_S: 0.35,
    /** Counting filter (1 Euro): min cutoff Hz and speed coefficient. Never used for drawing. */
    COUNT_MIN_CUT: 0.8,
    COUNT_BETA: 0.4,
    /** Gap longer than this resets the filter. ms. */
    GAP_MS: 300,
    /** An attempt starts when the drop passes ENTER (L). */
    ENTER: 0.1,
    /** The peak is confirmed after a fall of max(CONFIRM_ABS, CONFIRM_REL x peak). */
    CONFIRM_ABS: 0.06,
    CONFIRM_REL: 0.25,
    /** Counts only with a peak of at least MIN_PEAK (L); under it the dip is logged silently (never a rep) ... */
    MIN_PEAK: 0.2,
    /**
     * ... and MIN_PEAK_NO_KNEES with the knees not seen (lunge vs squat / a plain step back cannot be checked; a step
     * back toward a low phone leaves about 0.3 L of perspective in the signal on synthetic data).
     */
    MIN_PEAK_NO_KNEES: 0.45,
    /** ... and at least REL_PEAK of the median of the first REL_REPS counted peaks. */
    REL_PEAK: 0.45,
    REL_REPS: 3,
    /** Committed once back this share of the peak (RETURN_FLIP when the other leg led this rep). */
    RETURN: 0.5,
    RETURN_FLIP: 0.35,
    /** No new attempt for this long after a commit (on top of MIN_REP_MS between reps). ms. */
    REFRACTORY_MS: 300,
    /** The standing height is frozen while the drop is over this (L). */
    FREEZE: 0.1,
    /** A dip starting within ECHO_MS of a commit with a peak under ECHO_REL x the previous peak is ignored. */
    ECHO_MS: 600,
    ECHO_REL: 0.4,
    /** Under this peak (L) the lunge counts with the "go lower" tip. */
    FULL_PEAK: 0.45,
    /** Knee height difference left vs right, (knee - hip) / L at depth: at least LUNGE = a lunge, under SQUAT = squat-like. */
    ASYM_LUNGE: 0.2,
    ASYM_SQUAT: 0.12,
    /** Squat-like in lunge mode: true = logged, not counted; false = counted with a note. */
    SQUAT_STRICT: true,
    /** Torso length growing more than this share during an attempt = moved toward the phone: not counted. */
    MAX_L_GROWTH: 0.15,
    /** Shoulder width / L: at least FRONT = front view, at least OBLIQUE = oblique, else side. */
    VIEW_FRONT: 0.6,
    VIEW_OBLIQUE: 0.3,
    /**
     * Take the perspective of stepping toward / away from the phone out of the drop (true), with the horizon from the
     * camera pitch (motion sensor, else the standing torso in 3D, else level) and FOCAL = focal length in picture
     * heights (0.5 / tan(half the vertical field of view); about 0.78 for a 65° phone camera; a guess per device).
     */
    PERSPECTIVE: true,
    FOCAL: 0.78,
    /** After a commit a new attempt needs the drop back under max(ENTER, REARM x the last peak). */
    REARM: 0.35,
    /** Torso mode is chosen when an ankle was seen in under this share of the standing dwell's frames. */
    FEET_SEEN_SHARE: 0.6,
  },
  /** Squats (and later lunges). */
  SQUAT: {
    /**
     * A hand held on a chair, table or wall barely moves while the hips go down and up. Wrist travel / hip travel
     * over a rep below these = a hand on a support. Only judged when the hips travelled at least MIN_HIP_TRAVEL (T).
     */
    ANCHOR: { weak: 0.35, strong: 0.2, MIN_HIP_TRAVEL: 0.4 },
    /** A wrist within this many torso lengths of a seen knee while coming up = pushing on the knees. */
    HANDS_ON_KNEES: 0.25,
    /** Knee width / ankle width at the bottom, front view: knees caving in. */
    KNEE_CAVE: { weak: 0.8, strong: 0.65 },
  },
} as const;

export type Level = 0 | 1 | 2; // none, weak (tip), strong (not counted)
