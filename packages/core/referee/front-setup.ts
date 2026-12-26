// Before a push-up set filmed from the front (BOT practice): the camera checks and the start position. Advice and timing
// only: the counter (front-count.ts) judges every rep by itself.
import { FRONT_FACE, FRONT_LEGS } from './front.ts';
import { readFront } from './front-count.ts';
import { inFrame } from './frame.ts';
import { FACING_LIMIT, MIN_VISIBILITY } from './geometry.ts';
import { MATCH_SETUP, type SetupCheck, type SetupCheckId } from './setup.ts';
import type { Frame, Joint } from './types.ts';

/** Shoulders at least this wide in the picture (image heights), else "come closer": about 3.5 m away. */
const MIN_SHOULDERS = 0.08;
const LABELS: Record<SetupCheckId, string> = {
  body: 'Legs in view', side: 'Facing the phone', distance: 'Distance OK', light: 'Enough light', confidence: 'Body clearly seen', steady: 'Phone steady',
};
const IDS = Object.keys(LABELS) as SetupCheckId[];
const UPPER: readonly Joint[] = ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'];
const ARMS: readonly Joint[] = ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist'];

/** checkSetup for the front view: the same six checks (same ids), with both legs needed and "facing" in place of "side-on". */
export function checkFrontSetup(frames: readonly Frame[], { aspect, phoneMotion }: { aspect: number; phoneMotion: number | null }): SetupCheck[] {
  const T = MATCH_SETUP;
  const last = frames.at(-1);
  if (!last || frames.length < 5 || last.t - frames[0].t < T.WINDOW_MS * 0.7) {
    return IDS.map((id) => { const fix = id === 'body' ? 'Get into the picture' : 'Waiting for the camera'; return { id, label: LABELS[id], ok: false, fix, short: fix }; });
  }
  const reads = frames.map((f) => readFront(f, aspect));
  const share = (ok: (i: number) => boolean) => frames.filter((_, i) => ok(i)).length / frames.length >= T.PASS_SHARE;
  const vis = (f: Frame, j: Joint) => f.j[j]?.[3] ?? 0;
  const upperSeen = (f: Frame) => UPPER.every((j) => f.j[j] !== undefined && inFrame(f.j[j]!, aspect) && vis(f, j) >= MIN_VISIBILITY);
  const upperOk = share((i) => upperSeen(frames[i])), legsOk = share((i) => reads[i]?.legs === true);
  const mids = reads.filter((r) => r !== null).map((r) => r.y);
  const steady = phoneMotion !== null ? phoneMotion <= T.PHONE_MOTION : mids.length >= 5 && Math.max(...mids) - Math.min(...mids) <= T.STILL_DRIFT;
  const result: Record<SetupCheckId, [boolean, string]> = {
    body: [upperOk && legsOk, upperOk ? FRONT_LEGS : 'Show your whole body, head to feet'],
    side: [share((i) => { const r = reads[i]?.ratio; return r == null || r >= FACING_LIMIT; }), FRONT_FACE],
    // Side-on the shoulders overlap and say nothing about distance: 'side' asks for the turn first.
    distance: [share((i) => { const r = reads[i]; return r !== null && (r.sw >= MIN_SHOULDERS || (r.ratio !== null && r.ratio < FACING_LIMIT)); }), 'Move closer: about 2 m away'],
    light: [share((i) => ARMS.reduce((s, j) => s + vis(frames[i], j), 0) / ARMS.length >= T.LIGHT_CONFIDENCE), 'Add light: face a lamp or window'],
    confidence: [share((i) => ARMS.every((j) => vis(frames[i], j) >= MIN_VISIBILITY)), 'Show both arms and hold still'],
    steady: [steady, phoneMotion !== null ? 'Lean the phone so it can\'t move' : 'Keep still for a second'],
  };
  return IDS.map((id) => {
    const [ok, fix] = result[id];
    const c: SetupCheck = { id, label: LABELS[id], ok, fix: ok ? null : fix, short: ok ? null : fix };
    if (id === 'body' && !ok) c.cut = upperOk ? 'feet' : null;
    return c;
  });
}

/** Of the recent frames, at least this share must show the start position. */
const READY_SHARE = 0.8;
/**
 * In position for a front-view set: lying towards the camera, hands on the floor, knees and feet in the picture. The same
 * readings the counter needs, so a clock never starts where nothing can count. null = can't tell (nobody seen).
 */
export function frontReady(frames: readonly Frame[], aspect: number): boolean | null {
  const reads = frames.map((f) => readFront(f, aspect)).filter((r) => r !== null);
  if (reads.length < 3 || reads.length < frames.length * 0.3) return null;
  return reads.filter((r) => r.lying && r.legs).length >= reads.length * READY_SHARE;
}

