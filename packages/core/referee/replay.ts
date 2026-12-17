// Replays a "Save landmarks" file through the same session code the app runs (createSession with the same options,
// the same lighting flags at the same times, the same "I'm hanging" presses, warm-up from the 3-2-1, live from "Go").
// Pure: no file system, no clock. The command-line wrapper is tools/replay.ts (npm run replay).
import type { Decision, Frame, Joint, Landmark, RepEvent } from './types.ts';
import type { JudgeOptions } from './engine.ts';
import { createSession } from './session.ts';
import { REFEREES } from './exercises/index.ts';

/** Bumped when the counting rules change, so a saved file says which referee produced its live counts. */
export const REFEREE_VERSION = '2026.12-counting-33';

/** The options the app judges camera sets with (web CameraReferee's JUDGE). Used for files saved before format 2. */
export const APP_JUDGE: JudgeOptions = { anyAngle: true, support: true };

export type ReplayEvent = { t: number; kind: 'manual_arm' };

/** What the app writes next to the frames (format 2). Times are ms from the file's first frame. */
export type SessionInfo = {
  exercise: string;
  aspect: number;
  options: JudgeOptions;
  /** REFEREE_VERSION of the app that saved it, and its build commit ('dev' outside a deploy). */
  version: string;
  commit: string;
  /** When the session was created (the 3-2-1 started) and when "Go" was; null = never. */
  warmFrom: number | null;
  liveFrom: number | null;
  events: ReplayEvent[];
  /** The live session's own decision log and totals, to compare a replay against. */
  decisions?: Decision[];
  counted?: number;
  attempts?: number;
  /**
   * Phone tilt from the motion sensor at save time (degrees up from level), null = none. The app passes the tilt every
   * frame (pull-ups, dips, lunges); the file has only this one value, so the replay uses it for the whole set (a phone
   * that was moved during the set replays slightly differently).
   */
  sensorPitch?: number | null;
};

export type LightEntry = { t: number; on: { backlit: boolean; dark: boolean } };

export type ParsedFile = {
  format: number;
  exercise: string;
  aspect: number;
  frames: Frame[];
  light: LightEntry[];
  session: SessionInfo | null;
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function points(o: unknown, what: string): Partial<Record<Joint, Landmark>> {
  if (o === undefined) return {};
  if (!o || typeof o !== 'object') throw new Error(`${what}: not an object`);
  const out: Partial<Record<Joint, Landmark>> = {};
  for (const [k, v] of Object.entries(o)) {
    if (!Array.isArray(v) || v.length < 3 || !v.every(isNum)) throw new Error(`${what}.${k}: not [x, y, z(, confidence)]`);
    out[k as Joint] = v as unknown as Landmark;
  }
  return out;
}

/** Reads and checks a landmark file (format 1 or 2). Throws with the first problem found. */
export function parseLandmarkFile(text: string): ParsedFile {
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(text); } catch { throw new Error('not JSON'); }
  if (!raw || typeof raw !== 'object') throw new Error('not a landmark file');
  const format = raw.format;
  if (format !== 1 && format !== 2) throw new Error(`unknown format ${String(format)}`);
  if (typeof raw.exercise !== 'string') throw new Error('no exercise id');
  if (!isNum(raw.aspect) || raw.aspect <= 0) throw new Error('no picture aspect');
  if (!Array.isArray(raw.frames)) throw new Error('no frames');
  const frames: Frame[] = raw.frames.map((f: unknown, i: number) => {
    const o = f as Record<string, unknown>;
    if (!o || !isNum(o.t)) throw new Error(`frames[${i}]: no time`);
    const w = points(o.w, `frames[${i}].w`);
    return { t: o.t, j: points(o.j, `frames[${i}].j`), ...(o.w ? { w } : {}) } as Frame;
  });
  for (let i = 1; i < frames.length; i++) if (frames[i].t < frames[i - 1].t) throw new Error(`frames[${i}]: time goes backwards`);
  const light: LightEntry[] = Array.isArray(raw.light)
    ? (raw.light as Record<string, unknown>[]).filter((l) => isNum(l?.t) && l.on && typeof l.on === 'object')
      .map((l) => ({ t: l.t as number, on: { backlit: !!(l.on as LightEntry['on']).backlit, dark: !!(l.on as LightEntry['on']).dark } }))
    : [];
  const s = raw.session as SessionInfo | undefined;
  const session = s && typeof s === 'object' ? {
    ...s,
    options: s.options && typeof s.options === 'object' ? s.options : APP_JUDGE,
    warmFrom: isNum(s.warmFrom) ? s.warmFrom : null,
    liveFrom: isNum(s.liveFrom) ? s.liveFrom : null,
    events: Array.isArray(s.events) ? s.events.filter((e) => isNum(e?.t) && e.kind === 'manual_arm') : [],
  } : null;
  return { format, exercise: raw.exercise, aspect: raw.aspect, frames, light, session };
}

export type ReplayResult = {
  exercise: string;
  options: JudgeOptions;
  decisions: Decision[];
  reps: RepEvent[];
  counted: number;
  /** ms from the first replayed frame (the warm-up start, or "Go", or the file's first frame) to the first armed frame. */
  armedAfterMs: number | null;
  /** Where feeding started and where "Go" was, in file ms. */
  startAt: number;
  liveAt: number | null;
  frames: number;
};

/**
 * Feeds the file's frames through createSession exactly as the app did. Files without session info (format 1, or
 * a practice set saved before "Go") start at their first frame, live at once, with APP_JUDGE.
 */
export function replay(file: ParsedFile, opts: { exercise?: string } = {}): ReplayResult {
  const id = opts.exercise ?? file.session?.exercise ?? file.exercise;
  const ex = REFEREES[id];
  if (!ex) throw new Error(`unknown exercise "${id}" (one of: ${Object.keys(REFEREES).join(', ')})`);
  const options = file.session?.options ?? APP_JUDGE;
  // The app (CameraReferee): the session is made on the frame the 3-2-1 starts (warmFrom) and judges that frame; "Go"
  // happens after the session judged the frame at liveFrom, so live judging starts with the frame after it. A session
  // made only at "Go" (no warm-up) starts with the frame after liveFrom. No session info: from the first frame, live.
  const first = file.frames[0]?.t ?? 0;
  const warmAt = file.session ? file.session.warmFrom : null;
  const liveAt = file.session?.liveFrom ?? null;
  const startAt = warmAt ?? liveAt ?? first;
  const feeds = (t: number) => (warmAt !== null ? t >= warmAt : liveAt !== null ? t > liveAt : true);
  const s = createSession(ex, file.session?.aspect ?? file.aspect, options);
  const pitch = file.session?.sensorPitch;
  const setPitch = () => { if (typeof pitch === 'number' && Number.isFinite(pitch)) s.setCameraPitch(pitch); };
  setPitch();
  let warming = warmAt !== null;
  if (warming) s.warmUp();
  let li = 0, ei = 0;
  const light = file.light, events = file.session?.events ?? [];
  // The lighting the app passed at creation: the last sample up to then.
  while (li < light.length && light[li].t <= startAt) li++;
  if (li > 0) s.setLight(light[li - 1].on);
  let armedAt: number | null = null, n = 0;
  for (const f of file.frames) {
    if (!feeds(f.t)) continue;
    if (warming && liveAt !== null && f.t > liveAt) { s.goLive(); warming = false; }
    while (li < light.length && light[li].t <= f.t) s.setLight(light[li++].on);
    while (ei < events.length && events[ei].t <= f.t) { ei++; s.armNow(); }
    setPitch();
    const l = s.push(f);
    n++;
    if (armedAt === null && l.armed) armedAt = f.t;
  }
  const out = s.finish();
  return {
    exercise: id, options, decisions: s.decisions, reps: out.reps, counted: out.reps.filter((r) => r.valid).length,
    armedAfterMs: armedAt === null ? null : Math.round(armedAt - startAt), startAt, liveAt, frames: n,
  };
}

/** One line per decision and a totals line, for the replay command. */
export function formatReplay(r: ReplayResult, live?: SessionInfo | null): string {
  const lines = [`exercise ${r.exercise}  options ${JSON.stringify(r.options)}  frames ${r.frames}`];
  for (const d of r.decisions) {
    lines.push([
      `${(d.at_ms / 1000).toFixed(2).padStart(7)}s`,
      r.exercise,
      d.kind.padEnd(11),
      d.excursion === null || d.excursion === undefined ? 'excursion -' : `excursion ${d.excursion}`,
      d.need ? `need ${d.need}` : '',
      d.reason ? `- ${d.reason}` : '',
    ].filter(Boolean).join('  '));
  }
  const by = (k: Decision['kind']) => r.decisions.filter((d) => d.kind === k).length;
  lines.push(`totals: counted ${r.counted}, attempts ${r.reps.length} (partial ${by('partial')}, not counted ${by('not_counted')}), silent ${by('silent')}, dropped ${by('dropped')}`);
  lines.push(`time to armed: ${r.armedAfterMs === null ? 'never armed' : `${r.armedAfterMs} ms`} from the first replayed frame`);
  if (live && live.counted !== undefined) lines.push(`live session saved: counted ${live.counted}, attempts ${live.attempts ?? '?'} (version ${live.version}, commit ${live.commit})`);
  return lines.join('\n');
}
