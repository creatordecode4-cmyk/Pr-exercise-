// The ONE message shown over the video (real videos, Dec 2026: two red banners stacked and hid the middle of the
// picture). Most important first; one short line near the bottom. Pure, so it is unit-tested.
import type { referee } from '@pr/core';

export type Tone = 'bad' | 'ok' | 'calm';
export type Message = { text: string; tone: Tone };

export type MessageInput = {
  /** A problem with the app itself (camera stopped…). */
  note: string | null;
  /** The last rep's result, while it is fresh (about 2 s). */
  rep: { text: string; valid: boolean } | null;
  /** The session's banner: too close, camera, form fault right now. */
  banner: string | null;
  /** A body part the rep needs is not seen. */
  track: string | null;
  /** A calm tip (loose clothes, close mode, a cheat that is only a tip). */
  tip: string | null;
  /** Shown when nothing else is: what to do now. */
  idle: string;
  /** Instructions, not faults: shown calm, never red. */
  calm: readonly string[];
};

export function pickMessage(m: MessageInput): Message {
  if (m.note) return { text: m.note, tone: 'bad' };
  if (m.rep) return { text: m.rep.text, tone: m.rep.valid ? 'ok' : 'bad' };
  if (m.banner) return { text: m.banner, tone: m.calm.includes(m.banner) ? 'calm' : 'bad' };
  if (m.track) return { text: m.track, tone: 'bad' };
  if (m.tip) return { text: m.tip, tone: 'calm' };
  return { text: m.idle, tone: 'calm' };
}

/** Instructions from the referee that are shown calm (not red). */
export const calmBanners = (r: typeof referee) => [r.NOT_STANDING, r.TOO_CLOSE, r.HOLD_TOP] as const;
