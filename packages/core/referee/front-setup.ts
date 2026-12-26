// Before a push-up set filmed from the front (BOT practice): the camera checks and the start position. Advice and timing
// only: the counter (front-count.ts) judges every rep by itself.
import { FRONT_BACK } from './front.ts';
import { ARMS, frontNeed, readFront, type FrontNeed } from './front-read.ts';
import { MIN_VISIBILITY } from './geometry.ts';
import { MATCH_SETUP, type SetupCheck, type SetupCheckId } from './setup.ts';
import type { Frame, Joint } from './types.ts';

const LABELS: Record<SetupCheckId, string> = {
  body: 'Arms in view', side: 'Facing the phone', distance: 'Distance OK', light: 'Enough light', confidence: 'Arms clearly seen', steady: 'Phone steady',
};
const IDS = Object.keys(LABELS) as SetupCheckId[];

/** checkSetup for the front view: the same six checks (same ids). Shoulders, elbows and hands are needed, the legs are not. */
export function checkFrontSetup(frames: readonly Frame[], { aspect, phoneMotion }: { aspect: number; phoneMotion: number | null }): SetupCheck[] {
  const T = MATCH_SETUP;
  const last = frames.at(-1);
  if (!last || frames.length < 5 || last.t - frames[0].t < T.WINDOW_MS * 0.7) {
    return IDS.map((id) => { const fix = id === 'body' ? 'Get into the picture' : 'Waiting for the camera'; return { id, label: LABELS[id], ok: false, fix, short: fix }; });
  }
  const need = frontNeed(frames, aspect);
  const share = (ok: (f: Frame) => boolean) => frames.filter(ok).length / frames.length >= T.PASS_SHARE;
  const vis = (f: Frame, j: Joint) => f.j[j]?.[3] ?? 0;
  const mids = frames.map((f) => readFront(f, aspect)?.y).filter((y) => y !== undefined);
  const steady = phoneMotion !== null ? phoneMotion <= T.PHONE_MOTION : mids.length >= 5 && Math.max(...mids) - Math.min(...mids) <= T.STILL_DRIFT;
  const not = (...ids: FrontNeed['id'][]): [boolean, string] => (need && ids.includes(need.id) ? [false, need.text] : [true, '']);
  const result: Record<SetupCheckId, [boolean, string]> = {
    body: not('enter', 'arms', 'back'),
    side: not('face'),
    distance: need?.id === 'closer' ? [false, 'Move closer: about 1.5 m away'] : [need?.id !== 'back', FRONT_BACK],
    light: [share((f) => ARMS.reduce((s, j) => s + vis(f, j), 0) / ARMS.length >= T.LIGHT_CONFIDENCE), 'Add light: face a lamp or window'],
    confidence: [share((f) => ARMS.every((j) => vis(f, j) >= MIN_VISIBILITY)), 'Show both arms and hold still'],
    steady: [steady, phoneMotion !== null ? 'Lean the phone so it can\'t move' : 'Keep still for a second'],
  };
  return IDS.map((id) => {
    const [ok, fix] = result[id];
    return { id, label: LABELS[id], ok, fix: ok ? null : fix, short: ok ? null : fix };
  });
}

/** In position for a front-view set: facing the phone, hands on the floor, arms straight (frontNeed). null = nobody seen. */
export function frontReady(frames: readonly Frame[], aspect: number): boolean | null {
  if (frames.length < 3) return null;
  const need = frontNeed(frames, aspect);
  return need?.id === 'enter' ? null : need === null;
}
