// Push-ups filmed from the FRONT (side-view rules, the phone). Facing the camera no rep is ever counted (session.ts,
// FACING_GATE_MS); this only says WHY, at once: knees on the floor = the attempt is recorded as "not counted" the moment
// it is seen; legs not in the picture = say so. It can only add a "not counted": it never makes a rep count.
//
// How a knee on the floor looks from the front: hip, knee and ankle of a straight leg are on one line in space, so they
// are on one line in the picture too, from any camera height or distance. On the knees, the knee drops clearly under
// that line, and it is no longer above the ankle. Both must be true. Everything is measured in shoulder widths, so
// distance doesn't matter. UNTUNED: checked on synthetic bodies only (tests/pushup-front.test.ts).
import { dist, facingRatio } from './geometry.ts';
import type { PoseView } from './types.ts';

export const KNEES_ON_FLOOR = "Knees on the floor: lift them and keep your legs straight, knee push-ups don't count";
export const LEGS_NOT_VISIBLE = "I can't see your legs: move back until your knees and feet are in the picture";

/** Messages of the front-view counter (front-count.ts: BOT practice only). */
/** The label of a counted rep whose legs were not clearly seen: knees and hips could not be checked. */
export const LEGS_NOT_CHECKED = 'Legs not checked';
export const FRONT_BACK = 'Move the phone back';
export const FRONT_ARMS_OUT = 'Keep your shoulders, elbows and hands in the picture';
export const FRONT_STILL = 'Hold still at the top, arms straight';
export const FRONT_FACE = 'Face the phone: put it in front of your head';
export const FRONT_SHALLOW = 'Not deep enough: lower your chest until your elbows are about 90°';
export const FRONT_BODY = 'Body not straight: keep one line from shoulders to feet';
export const FRONT_TOP = 'Push all the way up between reps';
export const FRONT_HANDS = 'Keep both hands on the floor';

export const FRONT = {
  /** Shoulder width / torso in the picture. Lying towards the camera the torso looks short; sitting or standing up it reads about 0.75. */
  PRONE_RATIO: 0.85,
  /** Where the knee sits on the hip-to-ankle line in the picture (straight leg, 1 to 3 m away). */
  KNEE_SHARE: 0.62,
  /** Knee under that line, in shoulder widths: clearly down / clearly up again (between: keep the last reading). */
  KNEE_DOWN: 0.12, KNEE_UP: 0.06,
  /** ...and the knee at most this far above the ankle (a straight leg: 0.1 or more at the top). */
  ANKLE_GAP: 0.05,
  /** Knee evidence must hold this long. */
  KNEE_MS: 200,
  /** Legs unseen this long before saying so. */
  UNSEEN_MS: 500,
  /** Shoulders this far under their recent top (shoulder widths) = a push-up attempt; back above DROP_END = it ended. */
  DROP_START: 0.3, DROP_END: 0.15,
  /** How long the recent top looks back. */
  TOP_MS: 4_000,
} as const;

/** One frame: 'down' = clearly on the floor, 'up' = clearly not, null = can't tell (hidden, not lying, or in between). */
export function frontKnees(p: PoseView): 'down' | 'up' | null {
  const ls = p.get('left_shoulder'), rs = p.get('right_shoulder');
  const ratio = facingRatio(p);
  if (!ls || !rs || ratio === null || ratio < FRONT.PRONE_RATIO) return null;
  const sw = dist(ls, rs);
  const seen: ('down' | 'up' | null)[] = [];
  for (const s of ['left', 'right'] as const) {
    const h = p.get(`${s}_hip`), k = p.get(`${s}_knee`), a = p.get(`${s}_ankle`);
    if (!h || !k || !a) continue;
    const under = (k[1] - (h[1] + FRONT.KNEE_SHARE * (a[1] - h[1]))) / sw;
    const aboveAnkle = (a[1] - k[1]) / sw;
    seen.push(under >= FRONT.KNEE_DOWN && aboveAnkle <= FRONT.ANKLE_GAP ? 'down' : under <= FRONT.KNEE_UP ? 'up' : null);
  }
  // Both legs seen: they must agree. One leg hidden: the other decides.
  return seen.length && seen.every((v) => v === seen[0]) ? seen[0] : null;
}

/** At least one whole leg (hip, knee, ankle) is seen. */
const legSeen = (p: PoseView) => (['left', 'right'] as const).some((s) => p.get(`${s}_hip`) && p.get(`${s}_knee`) && p.get(`${s}_ankle`));

export type FrontRead = {
  kneesDown: boolean;
  legsHidden: boolean;
  /** true on the one frame where an attempt on the knees is rejected (once per attempt). */
  reject: boolean;
};

/** One per set. Feed every frame; `active` = counting is paused (facing the camera, or side-on can't be told). */
export function createFrontWatch() {
  let knees = false, since: number | null = null; // evidence against the current reading since
  let hiddenSince: number | null = null;
  let tops: { t: number; y: number }[] = [];
  let attempt = false, told = false;
  return (p: PoseView, t: number, active: boolean): FrontRead => {
    const ls = p.get('left_shoulder'), rs = p.get('right_shoulder');
    // Nobody there is not "legs hidden": a shoulder must be seen.
    if (legSeen(p) || (!ls && !rs)) hiddenSince = null; else hiddenSince ??= t;
    const legsHidden = hiddenSince !== null && t - hiddenSince >= FRONT.UNSEEN_MS;

    const v = frontKnees(p);
    if (legsHidden) { knees = false; since = null; }
    else if (v !== null) {
      if ((v === 'down') === knees) since = null;
      else { since ??= t; if (t - since >= FRONT.KNEE_MS) { knees = !knees; since = null; } }
    }

    const ratio = facingRatio(p);
    if (ls && rs && ratio !== null && ratio >= FRONT.PRONE_RATIO) {
      const y = (ls[1] + rs[1]) / 2;
      tops = tops.filter((o) => t - o.t <= FRONT.TOP_MS);
      tops.push({ t, y });
      const drop = (y - Math.min(...tops.map((o) => o.y))) / dist(ls, rs); // y grows downward
      if (!attempt && drop >= FRONT.DROP_START) { attempt = true; told = false; }
      else if (attempt && drop <= FRONT.DROP_END) attempt = false;
    } else if (ls && rs && ratio !== null) { tops = []; attempt = false; } // got up, or turned side-on
    const reject = active && attempt && knees && !told;
    if (reject) told = true;
    return { kneesDown: active && knees, legsHidden: active && legsHidden, reject };
  };
}
