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
    /** Hands above the feet by this many torso lengths = hands on something raised (both must be seen). */
    HANDS_RAISED: { weak: 0.35, strong: 0.6 },
    /** A wrist this close to the hip (torso lengths) = a hand on the thigh instead of the floor. */
    HAND_ON_THIGH: 0.35,
    /** How far the shoulders slide over the hands during one rep (torso lengths): rocking / shifting the body. */
    SHIFT: { weak: 0.5, strong: 0.8 },
  },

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
