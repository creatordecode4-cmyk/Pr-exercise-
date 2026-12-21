// Synthetic stress: the augmentations themselves, and the rule that noise, missing landmarks or an uneven frame rate
// never ADD reps (over the clips in docs/referee-fixtures). No known exceptions left: bounce and facing + dropout were
// fixed in 2026.12-counting-35 (MIN_OWN_REP_MS, FACING_HOLD_MS).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { parseLog, runLog, type LandmarkLog } from '../harness.ts';
import { addNoise, dropout, fpsJitter, mirror, stressVariants, tempo, uniform } from '../stress.ts';
import type { Frame } from '../types.ts';

const f = (t: number, x = 0.5): Frame => ({ t, j: { left_elbow: [x, 0.5, 0, 0.9], right_knee: [0.2, 0.7, 0, 0.8], nose: [0.3, 0.1, 0, 1] } });

test('augmentations are seeded: same seed, same frames; another seed, other frames', () => {
  const fr = Array.from({ length: 50 }, (_, i) => f(i * 33));
  assert.deepEqual(addNoise(fr, 0.01, 4), addNoise(fr, 0.01, 4));
  assert.notDeepEqual(addNoise(fr, 0.01, 4), addNoise(fr, 0.01, 5));
  assert.deepEqual(dropout(fr, 0.3, 2), dropout(fr, 0.3, 2));
  assert.deepEqual(fpsJitter(fr, 9), fpsJitter(fr, 9));
  const u = uniform(1), v = uniform(1);
  assert.equal(u(), v());
});

test('noise moves x and y only; dropout removes about p of the points', () => {
  const fr = Array.from({ length: 400 }, (_, i) => f(i * 33));
  const n = addNoise(fr, 0.01, 1);
  assert.equal(n[3].j.left_elbow![2], 0);
  assert.equal(n[3].j.left_elbow![3], 0.9);
  assert.notEqual(n[3].j.left_elbow![0], 0.5);
  const d = dropout(fr, 0.25, 1);
  const kept = d.reduce((s, x) => s + Object.keys(x.j).length, 0) / (fr.length * 3);
  assert.ok(kept > 0.7 && kept < 0.8, String(kept));
  assert.equal(dropout(fr, 0, 1).every((x, i) => Object.keys(x.j).length === Object.keys(fr[i].j).length), true);
});

test('fps jitter keeps every gap between 1000/30 and 1000/15 ms (within one source frame)', () => {
  const fr = Array.from({ length: 300 }, (_, i) => f(Math.round((i * 1000) / 30)));
  const j = fpsJitter(fr, 3);
  assert.ok(j.length < fr.length && j.length > fr.length / 2.2, String(j.length));
  for (let i = 1; i < j.length; i++) {
    const gap = j[i].t - j[i - 1].t;
    assert.ok(gap >= 1000 / 30 - 1 && gap <= 1000 / 15 + 1000 / 30 + 1, `gap ${gap}`);
  }
});

test('mirror flips x and swaps left and right; twice gives the original; tempo stretches times', () => {
  const fr = [f(0, 0.4)];
  const m = mirror(fr, 1.5);
  assert.deepEqual(m[0].j.right_elbow, [1.1, 0.5, 0, 0.9]);
  assert.deepEqual(m[0].j.left_knee, [1.3, 0.7, 0, 0.8]);
  assert.equal(m[0].j.left_elbow, undefined);
  assert.equal(m[0].j.nose![0], 1.2);
  const back = mirror(m, 1.5)[0].j.left_elbow!;
  assert.ok(Math.abs(back[0] - 0.4) < 1e-9);
  assert.deepEqual(tempo([f(100), f(200), f(300)], 1.2).map((x) => x.t), [100, 220, 340]);
  assert.deepEqual(tempo([f(100), f(300)], 0.8).map((x) => x.t), [100, 260]);
  assert.deepEqual(stressVariants(fr, 1.5).map((v) => v.kind), ['noise', 'dropout', 'fps', 'mirror', 'faster', 'slower']);
});

// ---- over the fixture clips ----

const dir = new URL('../../../../docs/referee-fixtures/', import.meta.url);
const clips: [string, LandmarkLog][] = readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()
  .map((x) => [x.slice(0, -6), parseLog(readFileSync(new URL(x, dir), 'utf8'))]);

const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);
const DROPS = [0.02, 0.05, 0.1, 0.15, 0.2, 0.3];

test('noise and uneven fps never raise the count (5 seeds, 3 noise levels, every clip)', () => {
  const ups: string[] = [];
  for (const [name, log] of clips) {
    const base = runLog(log).counted;
    for (let seed = 1; seed <= 5; seed++) {
      for (const s of [0.002, 0.004, 0.008]) {
        const c = runLog({ ...log, frames: addNoise(log.frames, s, seed) }).counted;
        if (c > base) ups.push(`${name} noise ${s} seed ${seed}: ${base} -> ${c}`);
      }
      const c = runLog({ ...log, frames: fpsJitter(log.frames, seed) }).counted;
      if (c > base) ups.push(`${name} fps seed ${seed}: ${base} -> ${c}`);
    }
  }
  assert.deepEqual(ups, []);
});

test('missing landmarks (dropout 2-30%, 10 seeds) never raise the count on any clip', () => {
  const ups: string[] = [];
  for (const [name, log] of clips) {
    const base = runLog(log).counted;
    for (const seed of SEEDS) for (const p of DROPS) {
      const c = runLog({ ...log, frames: dropout(log.frames, p, seed) }).counted;
      if (c > base) ups.push(`${name} dropout ${p} seed ${seed}: ${base} -> ${c}`);
    }
  }
  assert.deepEqual(ups, []);
});

test('facing the camera + missing landmarks counts 0 (10 seeds x 6 dropout levels, with uneven fps too)', () => {
  const counts: string[] = [];
  for (const name of ['syn_facing_4', 'syn_facing_4_drop10', 'syn_facing_4_drop20']) {
    const log = clips.find(([n]) => n === name)![1];
    for (const seed of SEEDS) for (const p of DROPS) {
      const frames = dropout(log.frames, p, seed);
      for (const [kind, fr] of [['dropout', frames], ['dropout+fps', fpsJitter(frames, seed)]] as const) {
        const c = runLog({ ...log, frames: fr }).counted;
        if (c !== 0) counts.push(`${name} ${kind} ${p} seed ${seed}: ${c}`);
      }
    }
  }
  assert.deepEqual(counts, []);
});

test('a bounce set (0.6 s reps) counts 0, the first rep too; one bounce before clean reps does not add a rep', () => {
  for (const name of ['syn_bounce_6', 'syn_bounce_first_only']) {
    const log = clips.find(([n]) => n === name)![1];
    assert.equal(runLog(log).counted, 0, name);
    for (const seed of SEEDS) assert.equal(runLog({ ...log, frames: addNoise(log.frames, 0.004, seed) }).counted, 0, `${name} seed ${seed}`);
  }
  assert.equal(runLog(clips.find(([n]) => n === 'syn_full_after_bounce')![1]).counted, 3);
});

test('legal clips keep their exact count under 2-10% dropout (10 seeds): the facing hold does not lose reps', () => {
  const lost: string[] = [];
  for (const [name, log] of clips.filter(([n]) => n.startsWith('syn_full_'))) {
    const base = runLog(log).counted;
    for (const seed of SEEDS) for (const p of [0.02, 0.05, 0.1]) {
      const c = runLog({ ...log, frames: dropout(log.frames, p, seed) }).counted;
      if (c !== base) lost.push(`${name} dropout ${p} seed ${seed}: ${base} -> ${c}`);
    }
  }
  assert.deepEqual(lost, []);
});

/** 0.9 s reps played 20% faster are 0.72 s reps: under MIN_REP_MS, so rightly not counted. */
const FASTER_IS_ILLEGAL = new Set(['syn_full_quick_09']);

test('mirror and tempo ±20% leave the count unchanged on every clip (faster: never more)', () => {
  const diff: string[] = [];
  for (const [name, log] of clips) {
    const base = runLog(log).counted;
    for (const v of stressVariants(log.frames, log.header.aspect).filter((x) => ['mirror', 'faster', 'slower'].includes(x.kind))) {
      if (v.kind === 'faster' && FASTER_IS_ILLEGAL.has(name)) {
        if (runLog({ ...log, frames: v.frames }).counted > base) diff.push(`${name} faster: more than ${base}`);
        continue;
      }
      const c = runLog({ ...log, frames: v.frames }).counted;
      if (c !== base) diff.push(`${name} ${v.kind}: ${base} -> ${c}`);
    }
  }
  assert.deepEqual(diff, []);
});

test('determinism: every clip judged twice gives the identical result', () => {
  for (const [name, log] of clips) assert.deepEqual(runLog(log), runLog(log), name);
});
