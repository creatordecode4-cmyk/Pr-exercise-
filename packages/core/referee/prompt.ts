// Camera setup: ONE short instruction at a time (shown big, and spoken by the phone), picked from the setup checks.
// Pure: no clock, camera or speech of its own. Changes nothing in how reps are judged or when a clock may start.
import type { FrontNeed } from './front-read.ts';
import type { SetupCheck, SetupCheckId } from './setup.ts';

export type PromptId = 'wait' | 'enter' | 'whole' | 'back' | 'feet' | 'head' | 'middle' | 'closer' | 'side' | 'shoulders'
  | 'light' | 'clear' | 'steady' | 'ready' | 'hold' | 'face' | 'arms' | 'pushup' | 'lock';
export type CameraPrompt = {
  id: PromptId;
  text: string;
  /** What the phone says; null = shown only. */
  say: string | null;
  /** Something is missing and a clock or a count waits for it: said every PROMPT_NAG_MS for as long as it is missing. */
  nag?: boolean;
};

/** Done on the floor: every push-up except against a wall, and the plank. */
export const onFloor = (id: string) => id === 'plank' || (id.endsWith('pushup') && id !== 'wall_pushup');

export type PromptInput = {
  /** 'live': a front-view set runs and nothing can be counted (FrontLive.missing): the only thing said during a set. */
  stage: 'setup' | 'position' | 'live';
  /** Filmed from the front (BOT push-ups): `checks` from checkFrontSetup, `sideOn` = frontReady. */
  front?: boolean;
  /** Front view: exactly what is missing (frontNeed). */
  need?: FrontNeed | null;
  /** Exercise on the floor: "Move back", not "Step back". */
  floor: boolean;
  /** No pose for a while (poseLost). */
  lost: boolean;
  checks: readonly SetupCheck[] | null;
  /** Position stage: sideOnSeen, the only thing that starts the 3-2-1. */
  sideOn: boolean | null;
  /** Setup stage: what to do when every check passes. */
  readyText: string;
};

const make = (id: PromptId, text: string, say: string | null = text): CameraPrompt => ({ id, text, say });

/** The one thing to fix first: be seen, whole body, distance, side-on, then light, clear view, steady phone. */
export function pickPrompt({ stage, front, need, floor, lost, checks, sideOn, readyText }: PromptInput): CameraPrompt {
  if (lost) return { ...make('enter', 'Step into the picture'), nag: front };
  // Getting into position comes after Start: during setup only what the camera needs.
  if (front && need && (stage !== 'setup' || !['pushup', 'lock', 'hold'].includes(need.id))) return { ...make(need.id, need.text), nag: true };
  if (stage === 'live') return make('wait', '', null);
  if (!checks) return make('wait', 'Starting the camera…', null);
  // Side-on is what starts the clock, so say it at once; the rest is advice by then.
  if (stage === 'position' && sideOn) return make('hold', 'Good. Hold still');
  const bad = (id: SetupCheckId) => checks.find((c) => c.id === id && !c.ok);
  const back = floor ? 'Move back' : 'Step back';
  const body = bad('body');
  if (body) {
    switch (body.cut) {
      case 'both': return make('back', back);
      case 'feet': return make('feet', `${back}. Show your feet`);
      case 'head': return make('head', `${back}. Show your head`);
      case 'other': return make('middle', 'Move to the middle');
      default: return make('whole', 'Show your whole body');
    }
  }
  if (bad('distance')) return make('closer', 'Come closer');
  if (bad('side') || (stage === 'position' && sideOn === false)) return make('side', 'Turn sideways');
  if (stage === 'position') return make('shoulders', 'Show your shoulders and hips');
  if (bad('light')) return make('light', 'Turn on a light');
  const clear = bad('confidence');
  if (clear) return make('clear', clear.short ?? 'Hold still', 'Hold still. I can\'t see you clearly');
  if (bad('steady')) return make('steady', 'Keep the phone still');
  return make('ready', readyText);
}

/** A new instruction must be true this long before it replaces the old one (no flicker). */
export const PROMPT_SETTLE_MS = 500;
/** An instruction stays at least this long, so it can be read and heard. Good news does not wait. */
export const PROMPT_MIN_MS = 1500;
/** The same instruction is said again after this long, at most PROMPT_SAY_MAX times in all. */
export const PROMPT_REPEAT_MS = 7000;
export const PROMPT_SAY_MAX = 4;
/** ...except when a clock or a count waits for it (nag): after this long, and never silent. */
export const PROMPT_NAG_MS = 5000;
const CALM: readonly PromptId[] = ['wait', 'ready', 'hold'];

export type PromptState = {
  shown: CameraPrompt | null;
  shownAt: number;
  next: PromptId | null;
  nextAt: number;
  saidAt: number;
  said: number;
};
export const NEW_PROMPT: PromptState = { shown: null, shownAt: 0, next: null, nextAt: 0, saidAt: 0, said: 0 };

/** One step (about 5 a second). `say` = speak this now. */
export function stepPrompt(s: PromptState, p: CameraPrompt, now: number): { state: PromptState; say: string | null } {
  const show = () => ({ state: { shown: p, shownAt: now, next: null, nextAt: 0, saidAt: now, said: 1 }, say: p.say });
  if (!s.shown) return show();
  if (p.id === s.shown.id) {
    const again = p.nag ? now - s.saidAt >= PROMPT_NAG_MS : !CALM.includes(p.id) && s.said < PROMPT_SAY_MAX && now - s.saidAt >= PROMPT_REPEAT_MS;
    return again
      ? { state: { ...s, shown: p, next: null, saidAt: now, said: s.said + 1 }, say: p.say }
      : { state: { ...s, shown: p, next: null }, say: null };
  }
  // "Hold still" comes from half a second of side-on already, and the 3-2-1 is a second away: at once.
  if (p.id === 'hold') return show();
  if (s.next !== p.id) return { state: { ...s, next: p.id, nextAt: now }, say: null };
  const seen = CALM.includes(p.id) || s.shown.id === 'wait' || now - s.shownAt >= PROMPT_MIN_MS;
  return seen && now - s.nextAt >= PROMPT_SETTLE_MS ? show() : { state: s, say: null };
}
