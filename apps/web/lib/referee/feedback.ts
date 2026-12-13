// Pure helpers for the web referee screen (no DOM, no audio), so they can be unit-tested.
// Storage is passed in (window.localStorage in the app, a Map in tests).
import type { referee } from '@pr/core';

export type KV = Pick<Storage, 'getItem' | 'setItem'>;

// ---------- spoken cues ----------

/** At most one spoken cue per this many ms. */
export const MIN_VOICE_GAP_MS = 3000;
/** The same sentence again waits longer, so a lasting fault isn't nagged every 3 s. */
export const SAME_CUE_GAP_MS = 8000;

/** Decides whether a cue may be spoken now. Returns true (and remembers it) or false (drop it, don't queue). */
export function createVoiceGate(gap = MIN_VOICE_GAP_MS, sameGap = SAME_CUE_GAP_MS) {
  let lastAt = -Infinity;
  let lastText = '';
  return (text: string, now: number): boolean => {
    if (now - lastAt < gap) return false;
    if (text === lastText && now - lastAt < sameGap) return false;
    lastAt = now;
    lastText = text;
    return true;
  };
}

/** "Hips sagging: squeeze your glutes…" -> "Hips sagging". Short enough to say while moving. */
export const shortCue = (message: string) => message.split(':')[0].trim();

/** What to say after a judged rep. */
export const repCue = (rep: referee.RepEvent) => (rep.valid ? 'Good rep' : rep.reason ? shortCue(rep.reason) : 'Not counted');

// ---------- sound settings (remembered) ----------

export type AudioPrefs = { sound: boolean; voice: boolean };
const AUDIO_KEY = 'pr.web.audio.v1';
export const DEFAULT_AUDIO: AudioPrefs = { sound: true, voice: true };

export function loadAudioPrefs(kv: KV): AudioPrefs {
  try {
    const v = JSON.parse(kv.getItem(AUDIO_KEY) ?? 'null') as Partial<AudioPrefs> | null;
    return { sound: typeof v?.sound === 'boolean' ? v.sound : true, voice: typeof v?.voice === 'boolean' ? v.voice : true };
  } catch {
    return { ...DEFAULT_AUDIO };
  }
}
export const saveAudioPrefs = (kv: KV, p: AudioPrefs) => kv.setItem(AUDIO_KEY, JSON.stringify(p));

// ---------- camera sets waiting for the server ----------

export type PendingSet = {
  sessionId: string;
  exerciseId: string;
  exerciseName: string;
  reps: referee.RepEvent[];
  flags: referee.IntegrityFlags;
};
const PENDING_KEY = 'pr.web.pendingSets.v1';

const readList = <T>(kv: KV, key: string): T[] => {
  try {
    const v = JSON.parse(kv.getItem(key) ?? '[]');
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return []; // corrupt storage: start a fresh list rather than break the page
  }
};

export const listPending = (kv: KV) => readList<PendingSet>(kv, PENDING_KEY);
/** Kept on this device until the server confirms, so closing the tab or losing signal never loses a set. */
export const addPending = (kv: KV, set: PendingSet) =>
  kv.setItem(PENDING_KEY, JSON.stringify([...listPending(kv).filter((p) => p.sessionId !== set.sessionId), set]));
export const removePending = (kv: KV, sessionId: string) =>
  kv.setItem(PENDING_KEY, JSON.stringify(listPending(kv).filter((p) => p.sessionId !== sessionId)));

// ---------- manual (unverified) sets: this device only ----------

export type ManualSet = { exerciseId: string; amount: number; unit: 'reps' | 'time'; at: string };
const MANUAL_KEY = 'pr.web.manualSets.v1';
export const MANUAL_KEEP = 50;

export const listManual = (kv: KV, exerciseId?: string) =>
  readList<ManualSet>(kv, MANUAL_KEY).filter((m) => !exerciseId || m.exerciseId === exerciseId);
export function addManual(kv: KV, set: ManualSet) {
  const list = [set, ...readList<ManualSet>(kv, MANUAL_KEY)].slice(0, MANUAL_KEEP);
  kv.setItem(MANUAL_KEY, JSON.stringify(list));
  return list;
}

// ---------- referee screen layout (remembered) ----------

export type BarSide = 'left' | 'right';
const LAYOUT_KEY = 'pr.web.referee.v1';
export function loadBarSide(kv: KV): BarSide {
  try {
    const v = JSON.parse(kv.getItem(LAYOUT_KEY) ?? 'null') as { barSide?: unknown } | null;
    return v?.barSide === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}
export const saveBarSide = (kv: KV, barSide: BarSide) => kv.setItem(LAYOUT_KEY, JSON.stringify({ barSide }));

/** "12 / 20" when a target was set, else "12". Holds show seconds. */
export function repHeadline(valid: number, target: number | null, unitSeconds: number | null): string {
  const n = unitSeconds ? valid * unitSeconds : valid;
  const s = unitSeconds ? ' s' : '';
  return target ? `${n}${s} / ${target}${s}` : `${n}${s}`;
}

/** The smaller line under the big number: "reps · 2 not counted". */
export function repSubline(valid: number, total: number, hold: boolean): string {
  const bad = total - valid;
  const base = hold ? 'held with good form' : valid === 1 ? 'clean rep' : 'clean reps';
  return bad > 0 ? `${base} · ${bad} not counted` : base;
}

// ---------- per-rep result line and countdown ----------

/** Seconds of countdown after every setup check passes. */
export const COUNTDOWN_S = 3;

/**
 * The line that stays on screen after each rep until the next one, so a rejected rep always says why:
 * "Rep 3 not counted: Not deep enough. Lower your chest until your elbows reach 90°".
 */
export function repLine(rep: referee.RepEvent, hold: boolean): string {
  const what = hold ? `Part ${rep.rep_no}` : `Rep ${rep.rep_no}`;
  if (rep.valid) return rep.reason ? `${what} counted. Tip: ${rep.reason.split(':')[0]}` : `${what} counted`;
  const [problem, fix] = (rep.reason ?? 'Not counted').split(': ');
  return `${what} not counted: ${problem}${fix ? `. ${fix.charAt(0).toUpperCase()}${fix.slice(1)}` : ''}`;
}

/** Whole seconds left in the countdown (3, 2, 1), 0 when it is over. */
export const countdownLeft = (startedAt: number, now: number) => Math.max(0, COUNTDOWN_S - Math.floor((now - startedAt) / 1000));
