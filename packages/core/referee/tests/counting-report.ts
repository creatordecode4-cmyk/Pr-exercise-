// Prints counts, misses, phantom attempts and time-to-armed per exercise on the SYNTHETIC scenarios (rep-synth.ts).
// node --experimental-strip-types --no-warnings packages/core/referee/tests/counting-report.ts
import { createSession, REFEREES, type Exercise, type Frame, type RepEvent } from '../index.ts';
import { scenario, type Kind, type Seg } from './rep-synth.ts';

export const CASES: { id: string; kind: Kind; deep: number; shallow: number; softTop: number }[] = [
  { id: 'pushup', kind: 'push', deep: 80, shallow: 96, softTop: 147 },
  { id: 'diamond_pushup', kind: 'push', deep: 80, shallow: 96, softTop: 147 },
  { id: 'wide_pushup', kind: 'push', deep: 80, shallow: 96, softTop: 147 },
  { id: 'knuckle_pushup', kind: 'push', deep: 80, shallow: 96, softTop: 147 },
  { id: 'decline_pushup', kind: 'push', deep: 80, shallow: 96, softTop: 147 },
  { id: 'incline_pushup', kind: 'raised_push', deep: 80, shallow: 96, softTop: 147 },
  { id: 'knee_pushup', kind: 'knee_push', deep: 80, shallow: 96, softTop: 147 },
  { id: 'squat', kind: 'squat', deep: 90, shallow: 116, softTop: 156 },
  { id: 'reverse_lunge', kind: 'lunge', deep: 90, shallow: 105, softTop: 156 },
];

const ten = (b: number) => Array.from({ length: 10 }, () => b);
export const SCENARIOS: Record<string, (c: (typeof CASES)[number]) => { segs: Seg[]; want: number; cam?: Parameters<typeof scenario>[2]; edit?: (f: Frame[]) => Frame[] }> = {
  clean10: (c) => ({ segs: [{ hold: 1.5 }, { reps: ten(c.deep) }, { hold: 1 }], want: 10 }),
  quickStart: (c) => ({ segs: [{ getIn: 1.5 }, { hold: 0.3 }, { reps: ten(c.deep) }, { hold: 1 }], want: 10 }),
  fastBackToBack: (c) => ({ segs: [{ hold: 1.5 }, { reps: ten(c.deep), secs: 1.0, rest: 0 }, { hold: 1 }], want: 10 }),
  shallowValid: (c) => ({ segs: [{ hold: 1.5 }, { reps: ten(c.shallow), secs: 1.2, rest: 0.1 }, { hold: 1 }], want: 10 }),
  softTop: (c) => ({ segs: [{ hold: 1.5 }, { reps: ten(c.deep), secs: 1.3, rest: 0.2, top: c.softTop }, { hold: 1 }], want: 10 }),
  startAtOnce: (c) => ({ segs: [{ getIn: 1.5 }, { hold: 0.1 }, { reps: ten(c.deep) }, { hold: 1 }], want: 10 }),
  phone15fps: (c) => ({ segs: [{ hold: 1.5 }, { reps: ten(c.deep), secs: 0.95, rest: 0 }, { hold: 1 }], want: 10, cam: { fps: 15, noise: 0.006 } }),
  // One mis-tracked frame (everything shifted 0.25 picture heights) near the bottom of every 2nd rep.
  glitchFrame: (c) => ({ segs: [{ hold: 1.5 }, { reps: ten(c.deep) }, { hold: 1 }], want: 10, edit: (fs) => fs.map((f, i) => (i > 45 && (i - 45) % 132 === 24 ? { t: f.t, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, [l![0], l![1] + 0.25, l![2], l![3]]])) } : f)) }),
  // The body lost for 0.4 s (12 frames, no landmarks) mid-rep, every 2nd rep.
  dropout: (c) => ({ segs: [{ hold: 1.5 }, { reps: ten(c.deep) }, { hold: 1 }], want: 10, edit: (fs) => fs.map((f, i) => (i > 45 && (i - 45) % 132 >= 18 && (i - 45) % 132 < 30 ? { t: f.t, j: {} } : f)) }),
  walk: () => ({ segs: [{ walk: 4 }], want: 0 }),
  wobble: () => ({ segs: [{ hold: 1.5 }, { wobble: 4 }], want: 0 }),
  getIn: () => ({ segs: [{ getIn: 2 }, { hold: 2 }], want: 0 }),
};

/** Runs one scenario like the web app does (support, any angle). `armedAt` = first frame where a descent would count. */
export function play(ex: Exercise, frames: Frame[]) {
  const s = createSession(ex, 16 / 9, { support: true, anyAngle: true });
  let armedAt: number | null = null;
  for (const f of frames) {
    const l = s.push(f);
    if (armedAt === null && l.armed) armedAt = f.t - frames[0].t;
  }
  const res = s.finish();
  return { reps: res.reps, armedAt, decisions: s.decisions };
}

const fmt = (r: RepEvent[]) => r.map((x) => (x.valid ? '✓' : '✗') + (x.reason ? `(${x.reason.slice(0, 28)})` : '')).join(' ');

if (import.meta.url === `file://${process.argv[1]}`) {
  const verbose = process.argv.includes('-v');
  console.log('exercise          scenario         counted/want  attempts  missed  phantom  armed_ms');
  for (const c of CASES) {
    for (const [name, mk] of Object.entries(SCENARIOS)) {
      const { segs, want, cam, edit } = mk(c);
      const fr = scenario(c.kind, segs, cam);
      const r = play(REFEREES[c.id], edit ? edit(fr) : fr);
      const counted = r.reps.filter((x) => x.valid).length;
      const phantom = want === 0 ? r.reps.length : Math.max(0, r.reps.length - want);
      console.log(`${c.id.padEnd(17)} ${name.padEnd(16)} ${String(counted).padStart(3)}/${String(want).padEnd(8)} ${String(r.reps.length).padStart(8)} ${String(Math.max(0, want - counted)).padStart(7)} ${String(phantom).padStart(8)} ${String(r.armedAt ?? '-').padStart(9)}`);
      if (verbose && (counted !== want || phantom)) console.log('   ', fmt(r.reps), r.decisions?.slice(0, 6).map((d) => `${d.at_ms}:${d.reason}`).join(' | '));
    }
  }
}
