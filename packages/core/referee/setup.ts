// Setup check, run before every set. Start stays blocked until every check passes.
import { FACING_LIMIT, facingRatio, poseView } from './geometry.ts';
import { jointWord, readKeys } from './frame.ts';
import type { Exercise, Frame } from './types.ts';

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

export type SetupCheckId = 'body' | 'side' | 'distance' | 'light' | 'confidence' | 'steady';
export type SetupCheck = { id: SetupCheckId; label: string; ok: boolean; fix: string | null };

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
};

/**
 * Runs all setup checks over the recent frames (oldest first, about SETUP.WINDOW_MS).
 * Every check has a plain fix the user can act on.
 */
export function checkSetup(ex: Exercise, frames: readonly Frame[], { aspect, phoneMotion }: Opts): SetupCheck[] {
  const last = frames.at(-1);
  const enough = frames.length >= 5 && last !== undefined && last.t - frames[0].t >= SETUP.WINDOW_MS * 0.7;
  if (!enough) {
    return (Object.keys(LABELS) as SetupCheckId[]).map((id) => ({
      id, label: LABELS[id], ok: false, fix: id === 'body' ? 'Step into the frame' : 'Waiting for the camera',
    }));
  }

  const reads = frames.map((f) => readKeys(ex, f, aspect));
  const share = (ok: (i: number) => boolean) => frames.filter((_, i) => ok(i)).length / frames.length >= SETUP.PASS_SHARE;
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
  const distanceOk = share((i) => extent(i) >= SETUP.MIN_EXTENT);

  const confOk = share((i) => reads[i].min >= SETUP.MIN_CONFIDENCE);
  const worst = now.keys.find((k) => (last.j[k]?.[3] ?? 0) < SETUP.MIN_CONFIDENCE);
  const lightOk = share((i) => reads[i].mean >= SETUP.LIGHT_CONFIDENCE);

  let steadyOk: boolean;
  if (phoneMotion !== null) steadyOk = phoneMotion <= SETUP.PHONE_MOTION;
  else {
    const hips = frames.map((f, i) => f.j[reads[i].keys.find((k) => k.endsWith('hip'))!]).filter((h) => h !== undefined);
    const xs = hips.map((h) => h[0]), ys = hips.map((h) => h[1]);
    steadyOk = hips.length >= 5 &&
      Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) <= SETUP.STILL_DRIFT;
  }

  const result: Record<SetupCheckId, [boolean, string]> = {
    body: [bodyOk, bodyFix],
    side: [sideOk, 'Turn sideways: your side should face the phone'],
    distance: [distanceOk, 'Move closer: about 2 m from the phone, your body filling most of the picture'],
    light: [lightOk, 'Add light: turn on a lamp or face a window (not with it behind you)'],
    confidence: [confOk, worst
      ? `Your ${jointWord(worst)} isn't clear: wear fitted clothes, clear the area around you`
      : 'Hold still for a second'],
    steady: [steadyOk, phoneMotion !== null
      ? 'Lean the phone on something so it doesn\'t move'
      : 'Keep the phone still and stand still for a second'],
  };
  return (Object.keys(LABELS) as SetupCheckId[]).map((id) => ({
    id, label: LABELS[id], ok: result[id][0], fix: result[id][0] ? null : result[id][1],
  }));
}

export const setupPassed = (checks: readonly SetupCheck[]) => checks.every((c) => c.ok);
