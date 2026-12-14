// What must be true before counting starts, and the advice shown meanwhile.
// Real feedback (Dec 2026): the full setup checklist was a hard gate. Someone doing push-ups facing a portrait phone
// never got "side-on", "phone steady" and "body clearly seen" green, so counting never started.
// Now only ONE thing gates counting: the body parts the rep is measured on (push-ups: shoulders, elbows, wrists)
// clearly seen for about a second. Everything else (side-on, landscape, distance, light, steadiness) is an amber tip.
// Pure (type-only imports), so it is unit-tested.
import type { referee } from '@pr/core';

export type GatePart = 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle';

export const GATE = {
  /** The parts must stay clearly seen this long before the 3-2-1. ms. */
  NEED_MS: 1000,
  /** "Clearly seen": smoothed model confidence at or above this. */
  MIN_CONF: 0.6,
  /** Once seen, the parts stay "seen" down to this (the referee's own minimum), so a wobble does not restart 3-2-1. */
  KEEP_CONF: 0.5,
  /** A dip shorter than this does not count as losing the parts. ms. */
  GRACE_MS: 300,
  /** Below this for every part: nobody is in the picture. */
  NOBODY: 0.3,
} as const;

/** BlazePose indices [left, right] per part. */
const IDX: Record<GatePart, [number, number]> = {
  shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16], hip: [23, 24], knee: [25, 26], ankle: [27, 28],
};

/**
 * The parts a rep is measured on. An exercise with support checks says so itself (support.needed: squats need only
 * shoulders and hips, so loose trousers never hold up the start). Else: arms for elbow exercises (push-ups, dips,
 * pull-ups), legs for knee ones, else the body line.
 */
export function gateParts(rule: referee.Exercise): GatePart[] {
  const needed = rule.support?.needed.filter((p): p is GatePart => p in IDX);
  if (needed?.length) return needed;
  if (rule.kind === 'reps' && rule.primary.name === 'elbow') return ['shoulder', 'elbow', 'wrist'];
  if (rule.kind === 'reps' && rule.primary.name === 'knee') return ['hip', 'knee', 'ankle'];
  return ['shoulder', 'hip', 'ankle'];
}

const REASON: Record<GatePart, string> = {
  shoulder: 'Shoulders not visible: move back so your upper body is in the picture',
  elbow: 'Elbows not visible: lift the phone a little',
  wrist: 'Hands not visible: keep your hands in the picture',
  hip: 'Hips not visible: move back a little',
  knee: 'Knees not visible: move back so your legs are in the picture',
  ankle: 'Feet not visible: move back or tilt the phone down',
};
export const NOBODY_REASON = 'Nobody found: step into the picture';
export const HOLD_REASON = 'Hold still… counting starts in a second';

/**
 * Is one side's chain (e.g. left shoulder, elbow, wrist) clearly seen? If not, the first part missing on the side
 * the camera sees better. `conf` = smoothed confidence per BlazePose landmark.
 */
export function gateCheck(conf: readonly number[], parts: readonly GatePart[], min: number = GATE.MIN_CONF): { ok: boolean; missing: GatePart | null; nobody: boolean } {
  const c = (i: number) => conf[i] ?? 0;
  const sides = [0, 1].map((s) => parts.map((p) => c(IDX[p][s])));
  if (sides.some((v) => v.every((x) => x >= min))) return { ok: true, missing: null, nobody: false };
  const nobody = sides.every((v) => v.every((x) => x < GATE.NOBODY));
  const better = sides[0].reduce((a, b) => a + b, 0) >= sides[1].reduce((a, b) => a + b, 0) ? sides[0] : sides[1];
  const i = better.findIndex((x) => x < min);
  return { ok: false, missing: parts[i] ?? null, nobody };
}

export type GateState = { ready: boolean; reason: string | null };

/**
 * Feeds frames; ready once the parts have been clearly seen (MIN_CONF) for NEED_MS. Once seen they only need
 * KEEP_CONF, and a dip shorter than GRACE_MS is ignored, so a wobbling confidence does not restart the countdown.
 */
export function createCountGate(parts: readonly GatePart[]) {
  let since: number | null = null, lastOk = -Infinity;
  return {
    /** `close`: the phone is close under the face (core looksClose): head and shoulders are enough to start. */
    push(conf: readonly number[], t: number, close = false): GateState {
      const g = close ? { ok: true, missing: null, nobody: false } : gateCheck(conf, parts, since === null ? GATE.MIN_CONF : GATE.KEEP_CONF);
      if (g.ok) lastOk = t;
      else if (since === null || t - lastOk > GATE.GRACE_MS) {
        since = null;
        return { ready: false, reason: g.nobody ? NOBODY_REASON : g.missing ? REASON[g.missing] : NOBODY_REASON };
      }
      since ??= t;
      return t - since >= GATE.NEED_MS ? { ready: true, reason: null } : { ready: false, reason: HOLD_REASON };
    },
    reset() { since = null; lastOk = -Infinity; },
  };
}

export type Tip = { id: string; text: string };

const TIP_TEXT: Partial<Record<referee.SetupCheckId, string>> = {
  side: 'Side-on is the most accurate',
  distance: 'Come a little closer',
  light: 'More light helps',
  steady: 'Keep the phone still',
  body: 'Whole body in view works best',
  confidence: 'Fitted clothes help the camera',
};

/**
 * Amber tips from the setup checks that are not met: advice only, they never stop counting.
 * Side-on is not suggested to someone the referee already judges from the front (`view` = 'front' with any-angle).
 */
export function setupTips(
  checks: readonly referee.SetupCheck[] | null,
  o: { portrait: boolean; landscapeBest: boolean; frontOk: boolean },
): Tip[] {
  const tips: Tip[] = [];
  if (o.portrait && o.landscapeBest) tips.push({ id: 'landscape', text: 'Landscape works best' });
  for (const c of checks ?? []) {
    if (c.ok || !TIP_TEXT[c.id]) continue;
    if (c.id === 'side' && o.frontOk) continue;
    tips.push({ id: c.id, text: TIP_TEXT[c.id]! });
  }
  return tips;
}
