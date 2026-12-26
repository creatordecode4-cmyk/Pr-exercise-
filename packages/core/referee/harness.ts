// Referee test harness: a landmark-log format (JSONL), a replay runner and accuracy metrics over labelled clips.
// Pure: no file system, no clock. The command-line wrapper is tools/eval.ts (npm run referee:eval), the clips live in
// docs/referee-fixtures. Nothing here changes how reps are judged: the runner feeds frames to the same createSession
// the phone uses.
//
// Privacy: a log holds landmarks only. No video, no pictures, no face points (only the single nose point the referee
// reads), no names, no user or account ids. The parser refuses anything else.
import type { Frame, Joint, Landmark } from './types.ts';
import { REFEREE_JOINTS, FACE_JOINTS } from './frame.ts';
import { compactFrame } from './recording.ts';
import { createSession } from './session.ts';
import { createFrontSession } from './front-count.ts';
import { REFEREES } from './exercises/index.ts';
import type { JudgeOptions } from './engine.ts';

export const LOG_FORMAT = 'pr-landmarks/1';

/** The first line of a log. Only these keys are allowed (no names, ids or free-form personal data). */
export type LogHeader = {
  format: typeof LOG_FORMAT;
  exercise: string;
  /** Picture width / height (x runs 0..aspect, y 0..1). */
  aspect: number;
  /** Nominal frames per second of the source (the real times are in each frame's t). */
  fps: number;
  /** true = made by a generator, false = a real camera. */
  synthetic: boolean;
  /** Free text about the setup, e.g. "realme 9, floor, 2 m, side-on, daylight". Never a name or an id. */
  source?: string;
  /** Judge options, when the clip should be judged like the web app; omitted = the phone (createSession defaults). */
  options?: JudgeOptions;
  /** 'front' = counted from the front, as in a BOT push-up match (createFrontSession). Omitted = the normal referee. */
  view?: 'front';
};

export type LandmarkLog = { header: LogHeader; frames: Frame[] };

const HEADER_KEYS = new Set(['format', 'exercise', 'aspect', 'fps', 'synthetic', 'source', 'options', 'view']);
const FRAME_KEYS = new Set(['t', 'j']);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isLandmark = (l: unknown): l is Landmark => Array.isArray(l) && l.length === 4 && l.every(isNum);

/** One header line, then one frame per line. Frames keep only the referee's body joints, rounded (compactFrame). */
export function serializeLog(log: LandmarkLog): string {
  const h: Record<string, unknown> = {};
  for (const k of HEADER_KEYS) if ((log.header as Record<string, unknown>)[k] !== undefined) h[k] = (log.header as Record<string, unknown>)[k];
  return [JSON.stringify(h), ...log.frames.map((f) => JSON.stringify(compactFrame(f)))].join('\n') + '\n';
}

/** Reads and checks a log. Throws with the line number of the first problem. */
export function parseLog(text: string): LandmarkLog {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('empty log');
  const read = (s: string, n: number) => {
    try { return JSON.parse(s) as Record<string, unknown>; } catch { throw new Error(`line ${n}: not JSON`); }
  };
  const h = read(lines[0], 1);
  if (!h || typeof h !== 'object' || Array.isArray(h)) throw new Error('line 1: no header');
  for (const k of Object.keys(h)) if (!HEADER_KEYS.has(k)) throw new Error(`line 1: key "${k}" is not allowed in a log header`);
  if (h.format !== LOG_FORMAT) throw new Error(`line 1: format must be "${LOG_FORMAT}"`);
  if (typeof h.exercise !== 'string' || !REFEREES[h.exercise]) throw new Error(`line 1: unknown exercise "${String(h.exercise)}"`);
  if (!isNum(h.aspect) || h.aspect <= 0) throw new Error('line 1: aspect must be a positive number');
  if (!isNum(h.fps) || h.fps <= 0) throw new Error('line 1: fps must be a positive number');
  if (typeof h.synthetic !== 'boolean') throw new Error('line 1: synthetic must be true or false');
  if (h.source !== undefined && typeof h.source !== 'string') throw new Error('line 1: source must be text');
  if (h.options !== undefined && (typeof h.options !== 'object' || h.options === null)) throw new Error('line 1: options must be an object');
  if (h.view !== undefined && (h.view !== 'front' || h.exercise !== 'pushup')) throw new Error('line 1: view must be "front", for push-ups only');
  const frames: Frame[] = [];
  let last = -Infinity;
  for (let i = 1; i < lines.length; i++) {
    const n = i + 1;
    const f = read(lines[i], n);
    for (const k of Object.keys(f ?? {})) if (!FRAME_KEYS.has(k)) throw new Error(`line ${n}: key "${k}" is not allowed in a frame`);
    if (!isNum(f.t)) throw new Error(`line ${n}: no time`);
    if (f.t < last) throw new Error(`line ${n}: time goes backwards`);
    last = f.t;
    const j: Frame['j'] = {};
    for (const [k, v] of Object.entries((f.j ?? {}) as Record<string, unknown>)) {
      if ((FACE_JOINTS as readonly string[]).includes(k)) throw new Error(`line ${n}: face point "${k}" is not allowed`);
      if (!(REFEREE_JOINTS as readonly string[]).includes(k)) throw new Error(`line ${n}: unknown joint "${k}"`);
      if (!isLandmark(v)) throw new Error(`line ${n}: ${k} is not [x, y, z, visibility]`);
      j[k as Joint] = v;
    }
    frames.push({ t: f.t, j });
  }
  if (!frames.length) throw new Error('no frames');
  return { header: h as unknown as LogHeader, frames };
}

// ---------- labels ----------

export const CLIP_TYPES = ['full', 'knee', 'half', 'sag', 'pike', 'bounce', 'facing', 'idle'] as const;
export type ClipType = (typeof CLIP_TYPES)[number];
/** Clips where no rep is legal: every counted rep is a false accept. */
export const NEGATIVE_TYPES: readonly ClipType[] = ['knee', 'half', 'sag', 'pike', 'bounce', 'facing', 'idle'];

/** What a person counted in the clip. `count`: the legal reps; `type`: what the clip shows. */
export type ClipLabel = { count: number; type: ClipType; note?: string };

/** Reads labels.json: { "<clip file name without .jsonl>": { "count": n, "type": "full" }, "_how": "..." }. */
export function parseLabels(text: string): Record<string, ClipLabel> {
  const raw = JSON.parse(text) as Record<string, unknown>;
  const out: Record<string, ClipLabel> = {};
  for (const [name, v] of Object.entries(raw)) {
    if (name.startsWith('_')) continue; // notes
    const l = v as Record<string, unknown>;
    if (!l || typeof l !== 'object') throw new Error(`${name}: not an object`);
    if (!Number.isInteger(l.count) || (l.count as number) < 0) throw new Error(`${name}: count must be a whole number, 0 or more`);
    if (!CLIP_TYPES.includes(l.type as ClipType)) throw new Error(`${name}: type must be one of ${CLIP_TYPES.join(', ')}`);
    if (NEGATIVE_TYPES.includes(l.type as ClipType) && l.count !== 0) throw new Error(`${name}: a "${String(l.type)}" clip has no legal reps (count 0)`);
    out[name] = { count: l.count as number, type: l.type as ClipType, ...(typeof l.note === 'string' ? { note: l.note } : {}) };
  }
  return out;
}

// ---------- runner ----------

export type ClipRun = { counted: number; attempts: number; reasons: (string | null)[]; durationMs: number };

/** Feeds every frame to createSession, live from the first frame (as the phone does once the clock starts). */
export function runLog(log: LandmarkLog, opts: { exercise?: string } = {}): ClipRun {
  const ex = REFEREES[opts.exercise ?? log.header.exercise];
  if (!ex) throw new Error(`unknown exercise "${opts.exercise ?? log.header.exercise}"`);
  const s = log.header.view === 'front' ? createFrontSession(log.header.aspect) : log.header.options ? createSession(ex, log.header.aspect, log.header.options) : createSession(ex, log.header.aspect);
  for (const f of log.frames) s.push(f);
  const r = s.finish();
  const fr = log.frames;
  return {
    counted: r.reps.filter((x) => x.valid).length,
    attempts: r.reps.length,
    reasons: r.reps.map((x) => (x.valid ? null : x.reason ?? 'not counted')),
    durationMs: fr.length > 1 ? fr[fr.length - 1].t - fr[0].t : 0,
  };
}

// ---------- metrics ----------

export type ClipScore = {
  name: string;
  type: ClipType;
  want: number;
  counted: number;
  exact: boolean;
  within1: boolean;
  /** Reps counted beyond the label (any clip). */
  over: number;
  /** Legal reps the referee missed. */
  under: number;
  /** Counted reps in a clip where no rep is legal (knee, half, sag, pike, bounce, facing). */
  falseAccepts: number;
  /** Counted reps in idle footage (nobody doing reps). */
  phantoms: number;
  minutes: number;
};

export function scoreClip(name: string, label: ClipLabel, run: ClipRun): ClipScore {
  const over = Math.max(0, run.counted - label.count);
  const negative = NEGATIVE_TYPES.includes(label.type);
  return {
    name, type: label.type, want: label.count, counted: run.counted,
    exact: run.counted === label.count,
    within1: Math.abs(run.counted - label.count) <= 1,
    over,
    under: Math.max(0, label.count - run.counted),
    falseAccepts: negative && label.type !== 'idle' ? run.counted : 0,
    phantoms: label.type === 'idle' ? run.counted : 0,
    minutes: run.durationMs / 60000,
  };
}

export type Summary = {
  group: string;
  clips: number;
  exactPct: number;
  within1Pct: number;
  /** Clips that counted more than the label. */
  overClips: number;
  falseAccepts: number;
  /** Counted reps per minute of idle footage; null without idle footage. */
  phantomsPerMin: number | null;
  /** Missed legal reps / all legal reps, percent; null without legal reps. */
  underPct: number | null;
};

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

export function summarizeClips(group: string, scores: readonly ClipScore[]): Summary {
  const idle = scores.filter((s) => s.type === 'idle');
  const idleMin = idle.reduce((m, s) => m + s.minutes, 0);
  const want = scores.reduce((n, s) => n + s.want, 0);
  return {
    group,
    clips: scores.length,
    exactPct: pct(scores.filter((s) => s.exact).length, scores.length),
    within1Pct: pct(scores.filter((s) => s.within1).length, scores.length),
    overClips: scores.filter((s) => s.over > 0).length,
    falseAccepts: scores.reduce((n, s) => n + s.falseAccepts, 0),
    phantomsPerMin: idleMin > 0 ? Math.round((idle.reduce((n, s) => n + s.phantoms, 0) / idleMin) * 100) / 100 : null,
    underPct: want ? pct(scores.reduce((n, s) => n + s.under, 0), want) : null,
  };
}

/** One summary per clip type that has clips, then "all". */
export function summarizeByType(scores: readonly ClipScore[]): Summary[] {
  const rows = CLIP_TYPES.filter((t) => scores.some((s) => s.type === t)).map((t) => summarizeClips(t, scores.filter((s) => s.type === t)));
  return [...rows, summarizeClips('all', scores)];
}

const cell = (v: string | number | null, w: number) => String(v ?? '-').padStart(w);

/** A fixed-width table for the terminal. */
export function formatTable(rows: readonly Summary[]): string {
  const head = `${'type'.padEnd(8)} ${cell('clips', 5)} ${cell('exact %', 8)} ${cell('±1 %', 6)} ${cell('over', 5)} ${cell('false acc', 9)} ${cell('phantom/min', 11)} ${cell('under %', 8)}`;
  return [head, ...rows.map((r) =>
    `${r.group.padEnd(8)} ${cell(r.clips, 5)} ${cell(r.exactPct, 8)} ${cell(r.within1Pct, 6)} ${cell(r.overClips, 5)} ${cell(r.falseAccepts, 9)} ${cell(r.phantomsPerMin, 11)} ${cell(r.underPct, 8)}`)].join('\n');
}

/**
 * The proposed merge gate (docs/referee-merge-gate.md) checks that this harness can judge from one run. The numbers are
 * PROPOSALS, not settled. `rows` from summarizeByType; `negatives`: how many negative (no legal rep) clips there are.
 */
export function gateFailures(rows: readonly Summary[], negatives: number): string[] {
  const out: string[] = [];
  const all = rows.find((r) => r.group === 'all');
  const full = rows.find((r) => r.group === 'full');
  if (!all) return ['no clips'];
  if (all.falseAccepts > 0) out.push(`false accepts ${all.falseAccepts} (must be 0)`);
  if (all.phantomsPerMin !== null && all.phantomsPerMin > 0) out.push(`phantom reps ${all.phantomsPerMin}/min on idle footage (must be 0)`);
  if (all.overClips > 0) out.push(`${all.overClips} clip(s) over-counted (must be 0)`);
  if (full && full.exactPct < 90) out.push(`legal clips exact ${full.exactPct}% (must be >= 90%)`);
  if (full && full.within1Pct < 98) out.push(`legal clips within ±1 ${full.within1Pct}% (must be >= 98%)`);
  if (all.underPct !== null && all.underPct > 5) out.push(`under-count ${all.underPct}% (must be <= 5%)`);
  if (negatives < 60) out.push(`only ${negatives} negative clips (the gate needs 60+ locked negatives)`);
  return out;
}
