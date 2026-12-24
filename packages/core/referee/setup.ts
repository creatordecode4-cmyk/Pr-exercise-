// Setup check, run before every set. Start stays blocked until every check passes (ranked / real sets);
// in a practice match vs a BOT the same checks are only advice (see prestart.ts).
// These checks only help the player set up: the referee's own gates and the server's checks are separate and unchanged.
import { FACING_LIMIT, facingRatio, poseView } from './geometry.ts';
import { inFrame, jointWord, readKeys } from './frame.ts';
import type { Exercise, Frame, Joint } from './types.ts';

export const SETUP = {
  /** Checks look at this much recent camera time. */
  WINDOW_MS: 1000,
  /** A check passes when it holds on this share of frames in the window (allows a blink of noise). */
  PASS_SHARE: 0.8,
  /** Every key joint at least this confident. */
  MIN_CONFIDENCE: 0.7,
  /** Mean key-joint confidence. PROXY for light: the detector gives no brightness value, and dim
   *  light is the usual cause of low confidence on a fully visible body. Revisit with real recordings. */
  LIGHT_CONFIDENCE: 0.8,
  /** Phone rotation, rad/s (from the motion sensor). Above this the phone is moving. */
  PHONE_MOTION: 0.25,
  /** Without a motion sensor: hip drift over the window, image heights. */
  STILL_DRIFT: 0.03,
  /** The body (key joints) must span at least this share of the image's width or height, else "move closer". */
  MIN_EXTENT: 0.4,
} as const;

export type SetupTuning = {
  WINDOW_MS: number; PASS_SHARE: number; MIN_CONFIDENCE: number; LIGHT_CONFIDENCE: number;
  PHONE_MOTION: number; STILL_DRIFT: number; MIN_EXTENT: number;
  /** Push-up / plank: feet may be out of the picture when shoulder, hip and knee are seen. */
  FEET_OPTIONAL: boolean;
};

/**
 * Faster, gentler pre-start checks for the camera sets on the phone (ranked battles and solo sets).
 * A check must hold about 0.5 s (was 1 s), light and "phone steady" are looser. Only the pre-start advice changes:
 * the referee still judges every rep with its own thresholds, and the server re-checks what it always checked.
 */
export const MATCH_SETUP: SetupTuning = {
  ...SETUP,
  WINDOW_MS: 500,
  LIGHT_CONFIDENCE: 0.75,
  PHONE_MOTION: 0.4,
  STILL_DRIFT: 0.05,
  FEET_OPTIONAL: true,
};

/** Exercises filmed side-on near the floor, where the feet are often just out of the picture. */
export const feetOptional = (ex: Exercise) => ex.id === 'plank' || ex.id.endsWith('pushup');

const FOOT_PARTS = ['ankle', 'heel', 'foot_index'];
const isFoot = (j: Joint) => FOOT_PARTS.includes(j.replace(/^(left|right)_/, ''));

/**
 * Key joints for the setup check. With feet optional (push-up / plank): when a foot joint is cut off or unclear but
 * the shoulder, hip and knee on that side are all in the picture and clearly seen, the foot joints are left out
 * and the knee is read instead.
 */
export function setupReads(ex: Exercise, frame: Frame, aspect: number, t: Pick<SetupTuning, 'FEET_OPTIONAL' | 'MIN_CONFIDENCE'>) {
  const r = readKeys(ex, frame, aspect);
  if (!t.FEET_OPTIONAL || !feetOptional(ex)) return r;
  const feet = r.keys.filter(isFoot);
  const footBad = feet.some((k) => r.outside.includes(k) || (frame.j[k]?.[3] ?? 0) < t.MIN_CONFIDENCE);
  if (!feet.length || !footBad) return r;
  const side = feet[0].startsWith('left') ? 'left' : 'right';
  const upper = (['shoulder', 'hip', 'knee'] as const).map((p) => frame.j[`${side}_${p}` as Joint]);
  const seen = upper.every((l) => l !== undefined && inFrame(l, aspect) && l[3] >= t.MIN_CONFIDENCE);
  if (!seen) return r;
  // The knee takes the feet's place, so distance and confidence are still judged on the visible body.
  const keys = [...r.keys.filter((k) => !isFoot(k)), `${side}_knee` as Joint].filter((k, i, a) => a.indexOf(k) === i);
  const conf = keys.map((k) => frame.j[k]?.[3] ?? 0);
  return {
    keys,
    outside: r.outside.filter((k) => !isFoot(k)),
    unclear: r.unclear.filter((k) => !isFoot(k)),
    min: Math.min(...conf),
    mean: conf.reduce((a, c) => a + c, 0) / conf.length,
  };
}

export type SetupCheckId = 'body' | 'side' | 'distance' | 'light' | 'confidence' | 'steady';
/** `fix`: the full advice; `short`: the same advice in one short phone line. Both null when the check is OK. */
export type SetupCheck = {
  id: SetupCheckId; label: string; ok: boolean; fix: string | null; short: string | null;
  /** 'body' only, while it fails: what is out of the picture now (null = nothing, or not known). */
  cut?: 'both' | 'head' | 'feet' | 'other' | null;
};

const LABELS: Record<SetupCheckId, string> = {
  body: 'Full body in frame',
  side: 'Side-on to the camera',
  distance: 'Distance OK',
  light: 'Enough light',
  confidence: 'Body clearly seen',
  steady: 'Phone steady',
};

type Opts = {
  /** Image width / height. */
  aspect: number;
  /** Peak phone rotation over the window, rad/s. null = no sensor (falls back to landmark drift). */
  phoneMotion: number | null;
  /** Thresholds. Default SETUP (the web page and older callers); the phone app passes MATCH_SETUP. */
  tuning?: SetupTuning;
};

/**
 * Runs all setup checks over the recent frames (oldest first, about SETUP.WINDOW_MS).
 * Every check has a plain fix the user can act on.
 */
export function checkSetup(ex: Exercise, frames: readonly Frame[], { aspect, phoneMotion, tuning }: Opts): SetupCheck[] {
  const T: SetupTuning = tuning ?? { ...SETUP, FEET_OPTIONAL: false };
  const last = frames.at(-1);
  const enough = frames.length >= 5 && last !== undefined && last.t - frames[0].t >= T.WINDOW_MS * 0.7;
  if (!enough) {
    return (Object.keys(LABELS) as SetupCheckId[]).map((id) => {
      const fix = id === 'body' ? 'Step into the frame' : 'Waiting for the camera';
      return { id, label: LABELS[id], ok: false, fix, short: fix };
    });
  }

  const reads = frames.map((f) => setupReads(ex, f, aspect, T));
  const share = (ok: (i: number) => boolean) => frames.filter((_, i) => ok(i)).length / frames.length >= T.PASS_SHARE;
  const now = reads.at(-1)!;

  // body: every key joint inside the image
  const bodyOk = share((i) => reads[i].outside.length === 0);
  const cut = now.outside.map(jointWord);
  const headCut = cut.includes('nose');
  const feetCut = cut.some((w) => ['ankle', 'heel', 'toes', 'knee'].includes(w));
  const bodyFix = headCut && feetCut ? 'Move back about 1 metre so your head and feet fit'
    : headCut ? 'Move back or tilt the phone up: your head is cut off'
    : feetCut ? 'Move back or tilt the phone down: your feet are cut off'
    : cut.length ? `Move to the middle of the frame: your ${cut[0]} is cut off` : 'Stay inside the frame';
  const bodyShort = headCut && feetCut ? 'Step back ~1 m: fit head and feet'
    : headCut ? 'Step back or tilt up: head cut off'
    : feetCut ? 'Step back or tilt down: feet cut off'
    : cut.length ? `Move to the middle: ${cut[0]} cut off` : 'Stay inside the frame';

  // side: shoulders overlap when side-on
  const sideOk = share((i) => {
    const r = facingRatio(poseView(frames[i]));
    return r === null || r < FACING_LIMIT;
  });

  // distance: the body big enough in the picture to judge angles (too close is caught by "body": it gets cut off)
  const extent = (i: number) => {
    const pts = reads[i].keys.map((k) => frames[i].j[k]).filter((l) => l !== undefined);
    if (pts.length < 2) return 0;
    const xs = pts.map((l) => l[0]), ys = pts.map((l) => l[1]);
    return Math.max((Math.max(...xs) - Math.min(...xs)) / aspect, Math.max(...ys) - Math.min(...ys));
  };
  const distanceOk = share((i) => extent(i) >= T.MIN_EXTENT);

  const confOk = share((i) => reads[i].min >= T.MIN_CONFIDENCE);
  const worst = now.keys.find((k) => (last.j[k]?.[3] ?? 0) < T.MIN_CONFIDENCE);
  const lightOk = share((i) => reads[i].mean >= T.LIGHT_CONFIDENCE);

  let steadyOk: boolean;
  if (phoneMotion !== null) steadyOk = phoneMotion <= T.PHONE_MOTION;
  else {
    const hips = frames.map((f, i) => f.j[reads[i].keys.find((k) => k.endsWith('hip'))!]).filter((h) => h !== undefined);
    const xs = hips.map((h) => h[0]), ys = hips.map((h) => h[1]);
    steadyOk = hips.length >= 5 &&
      Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) <= T.STILL_DRIFT;
  }

  const result: Record<SetupCheckId, [boolean, string, string]> = {
    body: [bodyOk, bodyFix, bodyShort],
    side: [sideOk, 'Turn sideways: your side should face the phone', 'Turn sideways to the phone'],
    distance: [distanceOk, 'Move closer: about 2 m from the phone, your body filling most of the picture', 'Move closer: about 2 m away'],
    light: [lightOk, 'Add light: turn on a lamp or face a window (not with it behind you)', 'Add light: face a lamp or window'],
    confidence: [confOk, worst
      ? `Your ${jointWord(worst)} isn't clear: wear fitted clothes, clear the area around you`
      : 'Hold still for a second', worst ? `Your ${jointWord(worst)} isn't clear` : 'Hold still for a second'],
    steady: [steadyOk, phoneMotion !== null
      ? 'Lean the phone on something so it doesn\'t move'
      : 'Keep the phone still and stand still for a second', phoneMotion !== null ? 'Lean the phone so it can\'t move' : 'Keep still for a second'],
  };
  return (Object.keys(LABELS) as SetupCheckId[]).map((id) => {
    const [ok, fix, short] = result[id];
    const c: SetupCheck = { id, label: LABELS[id], ok, fix: ok ? null : fix, short: ok ? null : short };
    if (id === 'body' && !ok) c.cut = headCut && feetCut ? 'both' : headCut ? 'head' : feetCut ? 'feet' : cut.length ? 'other' : null;
    return c;
  });
}

export const setupPassed = (checks: readonly SetupCheck[]) => checks.every((c) => c.ok);
