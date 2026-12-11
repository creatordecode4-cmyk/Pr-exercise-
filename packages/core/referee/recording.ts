// Landmark recordings: the "Record fixture" dev mode writes these; tests read them.
// Same file shape as tests/fixtures/*.json (one frame per line, so git diffs stay readable).
import { REFEREE_JOINTS as JOINTS } from './frame.ts';
import type { Frame, Joint, Landmark } from './types.ts';

export type Recording = {
  /** false = a real camera recording. */
  synthetic: boolean;
  fps: number;
  exercise?: string;
  /** Image width / height (x runs 0..aspect). */
  aspect?: number;
  /** Free text, e.g. "Pixel 8, back camera, model full". Never a user name or id. */
  device?: string;
  recordedAt?: string;
  frames: Frame[];
};


const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Rounds to 4 decimals (0.1 mm-ish at 2 m; well under detector noise) to keep files small. */
export function compactFrame(f: Frame): Frame {
  const j: Frame['j'] = {};
  for (const k of JOINTS) {
    const l = f.j[k];
    if (l) j[k] = [r4(l[0]), r4(l[1]), r4(l[2]), r4(l[3])];
  }
  return { t: Math.round(f.t), j };
}

export function serializeRecording(r: Recording): string {
  const { frames, ...meta } = r;
  const head = JSON.stringify(meta).slice(0, -1);
  return `${head},"frames":[\n${frames.map((f) => JSON.stringify(compactFrame(f))).join(',\n')}\n]}\n`;
}

const isLandmark = (l: unknown): l is Landmark =>
  Array.isArray(l) && l.length === 4 && l.every((v) => typeof v === 'number' && Number.isFinite(v));

/** Reads a recording and checks its shape. Throws with the first problem found. */
export function parseRecording(text: string): Recording {
  const r = JSON.parse(text) as Recording;
  if (typeof r !== 'object' || r === null) throw new Error('recording: not an object');
  if (typeof r.synthetic !== 'boolean') throw new Error('recording: "synthetic" must be true or false');
  if (!(r.fps > 0)) throw new Error('recording: "fps" must be a positive number');
  if (!Array.isArray(r.frames) || r.frames.length === 0) throw new Error('recording: no frames');
  let lastT = -Infinity;
  r.frames.forEach((f, i) => {
    if (typeof f?.t !== 'number' || f.t < lastT) throw new Error(`recording: frame ${i} time missing or going back`);
    lastT = f.t;
    for (const [k, l] of Object.entries(f.j ?? {})) {
      if (!JOINTS.includes(k as Joint)) throw new Error(`recording: frame ${i} unknown joint ${k}`);
      if (!isLandmark(l)) throw new Error(`recording: frame ${i} joint ${k} is not [x, y, z, visibility]`);
    }
  });
  return r;
}
