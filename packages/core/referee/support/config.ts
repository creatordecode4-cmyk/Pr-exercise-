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
    /** In position this long before counting starts. ms. */
    HOLD_MS: 1000,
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
   * Pull-ups (web app, support checks on; counted by support/cycle.ts). Real phone test (Dec 2026): 4 clean reps
   * gave 13 "not counted" attempts and 1 counted rep. Units: L = the arm length (shoulder to elbow to wrist) learned
   * at the dead hang, so the phone distance does not matter. "Progress" = 0 at the dead hang, 1 = chin over the bar.
   * Thresholds checked on synthetic landmark sequences only (tests/pullup-dip.test.ts).
   */
  PULLUP: {
    /** In hanging position (hands above the shoulders by this share of L) this long before attempts count. ms. */
    HANG_HOLD_MS: 1000,
    /** Out of hanging position this long = lost (dropped off the bar, standing): the attempt in progress is dropped. */
    HANG_LOST_MS: 500,
    /** Hanging = wrists (or the remembered bar line) at least this far above the shoulders, in L. Standing arms down: below. */
    HANG_WRIST_ABOVE: 0.05,
    /** Nose height at the top that counts as "chin over the bar": the nose at least this far above the bar, in L. */
    NOSE_TOP: 0.0,
    /** Shoulder height under the bar at the top when the nose is not seen (view from behind), in L. */
    SHOULDER_TOP: 0.3,
    /** Frames the target (chin over the bar; full dip depth) must be seen in one attempt to count as reached. */
    FULL_FRAMES: 2,
    /** An attempt starts when progress passes this (hysteresis: it must drop below REST to be back at the hang). */
    START: 0.35,
    /** Back at the hang: progress below this. */
    REST: 0.2,
    /** On the way down, a drop of at least this much progress then a new pull = the next attempt (smaller = wobble). */
    RETURN_DROP: 0.35,
    /** "Arms near straight" at the hang: elbow at least this (2D), or shoulder-to-wrist at least LOCK_REACH of L. deg. */
    LOCK_ELBOW: 150,
    LOCK_REACH: 0.88,
    /** Frames a new state must hold before the counter believes it (start, top, rest). */
    HOLD_FRAMES: 3,
    /** Median filter length on each raw signal, then an EMA with this weight on the newest value. */
    MEDIAN: 5,
    EMA: 0.5,
    /** Frames of hang kept for the baselines (arm length, nose and shoulder height under the bar). */
    BASE_FRAMES: 90,
    /** Hips (or ankles) swinging sideways more than this (L, max - min over the rep) = swinging / kipping: a tip only. */
    SWING: 0.45,
    /** Form score of a swinging rep (it still counts, with the tip). */
    SWING_SCORE: 0.8,
    /** An attempt shorter than this that never reached the target is a tracking spike, not a pull-up. ms. */
    MIN_ATTEMPT_MS: 700,
    /**
     * READY (real phone test, Dec 2026: just hanging or getting on made ~10 "not counted" entries): no attempt can
     * start until the start position (progress <= READY_ZONE, below START; arms straight) is held this long (ms), with the progress
     * moving less than STEADY and the hips swinging less than STEADY_SWING (L) meanwhile. LOCK_PROGRESS: arms not measurable, but the body this close to the start
     * position counts as straight (also used for "back at the start" at the end of a rep).
     */
    READY_MS: 1000,
    READY_ZONE: 0.25,
    STEADY: 0.25,
    STEADY_SWING: 0.3,
    LOCK_PROGRESS: 0.1,
    /**
     * An attempt that never reached the target is told as "not counted" only when it went at least FAIL_MIN of the
     * way (0..1); smaller movements are silent. A fail less than MERGE_MS (ms) after the last fail is merged into it.
     */
    FAIL_MIN: 0.6,
    MERGE_MS: 1500,
    /** Debug trace: frames kept (shown with ?debug=1 and saved in the landmarks file). */
    TRACE_FRAMES: 300,
    /** Frames of hand positions kept for the bar line (about 1 s; the hands don't move on the bar). */
    BAR_FRAMES: 30,
    /**
     * Hands moved (getting on or off, re-gripping, letting go): the wrists (median of STILL_FRAMES frames) drifted more
     * than this (L) from where they last settled, or sit this far from the bar line. The gate closes at once and must
     * hold again.
     */
    BAR_SNAP: 0.4,
    STILL_FRAMES: 5,
    /** Front or side view (both exercises): shoulder width / arm length above this = facing the phone (or the back). */
    FRONT_WIDTH: 0.3,
    /** The hang baseline must be at least this far (L) from the top target, else the progress is not trusted. */
    MIN_SPAN: 0.3,
  },

  /**
   * Dips (web app, support checks on; support/cycle.ts). L = arm length at the top (arms locked out). "Progress" =
   * shoulder drop below the top, as a share of FULL_DROP: 1 = shoulders at about elbow level (elbow about 90°).
   */
  DIP: {
    /** Supported on the hands (shoulders above the wrists by at least this share of L) this long before attempts count. */
    SUPPORT_HOLD_MS: 1000,
    SUPPORT_LOST_MS: 500,
    /** Supported = shoulders above the wrists by at least this, in L. Standing next to the bars: the wrists hang below. */
    SHOULDER_ABOVE: 0.2,
    /** Shoulder drop from the top (in L) that is full depth: shoulders at about elbow level. */
    FULL_DROP: 0.4,
    /**
     * Below this share of full depth the dip is NOT counted ("Go lower"; below FAIL_MIN it is silent); between
     * MIN_DEPTH and 1 it counts with a "partial" tip (the gray zone).
     */
    MIN_DEPTH: 0.9,
    /** Side view: an elbow angle at or below this is full depth on its own. deg. */
    FULL_ELBOW: 95,
    /** Side view: elbow angle at the top (arms locked) used to turn the elbow into progress. deg. */
    TOP_ELBOW: 165,
    START: 0.3,
    REST: 0.15,
    RETURN_DROP: 0.35,
    /** Locked out at the top: elbow at least this (side view), or shoulder-to-wrist at least LOCK_REACH of L. */
    LOCK_ELBOW: 150,
    LOCK_REACH: 0.88,
    HOLD_FRAMES: 3,
    MEDIAN: 5,
    EMA: 0.5,
    BASE_FRAMES: 90,
    FULL_FRAMES: 2,
    MIN_ATTEMPT_MS: 700,
    /** READY, silence and merging: as for pull-ups. */
    READY_MS: 1000,
    READY_ZONE: 0.22,
    STEADY: 0.25,
    STEADY_SWING: 0.3,
    LOCK_PROGRESS: 0.1,
    FAIL_MIN: 0.6,
    MERGE_MS: 1500,
    TRACE_FRAMES: 300,
    /** Hand line memory and "hands moved off the bars" limit, as for pull-ups. */
    BAR_FRAMES: 30,
    BAR_SNAP: 0.25,
    STILL_FRAMES: 5,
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
