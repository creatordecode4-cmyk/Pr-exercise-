// Front-view push-ups read badly at the bottom, as on a real phone (hands jumping or lost, low hips that look like
// sitting): real reps still count, everything else still counts 0, and an attempt that ends uncounted says why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRONT_SHALLOW, FRONT_TOP, KNEES_ON_FLOOR } from '../front.ts';
import { INTEGRITY_REASONS } from '../integrity.ts';
import type { Frame } from '../types.ts';
import { atBottom, BOTTOM_FAULTS, frontMove, frontSet, FRONT_CAMS, type FrontCam, type Tempo } from './pushup-synth.ts';
import { ALL_CAMS, at, counted, every, LOWER, play } from './front-help.ts';

const faulty: [string, (f: Frame[]) => Frame[]][] = [...BOTTOM_FAULTS.map((b) => [b, (f: Frame[]) => atBottom(f, b)] as [string, (f: Frame[]) => Frame[]]),
  ['noisy hands and hips like sitting', (f) => atBottom(f, 'wrists noisy', 'hips read like sitting')]];
const low = (f: Frame[], fps: number) => every(30 / fps, f);

test('hands or hips read badly at the bottom: every real rep counts, 30 and 10 fps', () => {
  for (const cam of ALL_CAMS) for (const [name, bad] of faulty) for (const o of [{}, { hide: LOWER }] as FrontCam[]) for (const fps of [30, 10]) for (const tempo of [{}, { secs: 1.3, rest: 0.2 }] as Tempo[]) {
    assert.equal(counted(bad(low(frontSet(4, undefined, { ...cam, ...o }, tempo), fps)), cam.aspect), 4, `${name}, ${JSON.stringify(tempo)}, ${fps} fps, ${at(cam)}`);
  }
});

test('...and half reps, bounces and knees clearly seen on the floor still count 0', () => {
  for (const cam of ALL_CAMS) for (const [name, bad] of faulty) for (const fps of [30, 10]) {
    const none = (f: Frame[], what: string) => assert.equal(counted(bad(low(f, fps)), cam.aspect), 0, `${what}, ${name}, ${fps} fps, ${at(cam)}`);
    for (const bottom of [110, 125]) none(frontSet(3, undefined, cam, { bottom }), `half ${bottom}`);
    for (const [secs, rest] of [[0.5, 0.3], [0.7, 0]]) none(frontSet(4, undefined, cam, { secs, rest }), `bounce ${secs}`);
    if (!name.includes('hips')) none(frontSet(3, () => ({ legs: 'knees' }), cam), 'knees');
  }
  assert.ok(play(atBottom(frontSet(3, () => ({ legs: 'knees' })), 'wrists noisy')).r.reps.every((x) => x.reason === KNEES_ON_FLOOR));
  assert.ok(play(atBottom(frontSet(3, undefined, {}, { bottom: 120 }), 'wrists noisy')).r.reps.every((x) => x.reason === FRONT_SHALLOW));
});

test('getting up from a push-up, then standing, sitting, squatting or nodding: 0 counted, legs seen or not', () => {
  for (const cam of ALL_CAMS) for (const o of [{}, { hide: LOWER }] as FrontCam[]) for (const fps of [30, 10])
    for (const move of ['stand', 'sit', 'squats', 'nodding', 'wobble', 'rocking', 'child pose', 'sitting, leaning forward and back', 'standing, arms hanging, bouncing'])
      assert.equal(counted(low(frontMove(move, { ...cam, ...o }, 9), fps), cam.aspect), 0, `${move}, ${fps} fps, ${at(cam)}`);
});

test('a short loss of the whole body at the bottom keeps the rep; a long one ends it and says why', () => {
  const f = frontSet(1, undefined, FRONT_CAMS[5], { secs: 3 }); // the bottom is at 3.0 s
  const gone = (ms: number) => f.map((x) => (Math.abs(x.t - 3000) < ms / 2 ? { t: x.t, j: {} } : x));
  assert.equal(counted(gone(270)), 1);
  const { r } = play(gone(1500));
  assert.deepEqual(r.reps.map((x) => [x.valid, x.reason]), [[false, INTEGRITY_REASONS.low_confidence]]);
});

test('going down and staying down is told, not forgotten', () => {
  const f = frontSet(1, undefined, FRONT_CAMS[5]), i = f.findIndex((x) => x.t >= 2300);
  const stay = Array.from({ length: 14 * 30 }, (_, k) => ({ t: f[i].t + ((k + 1) * 1000) / 30, j: f[i].j }));
  assert.deepEqual(play([...f.slice(0, i + 1), ...stay]).r.reps.map((x) => [x.valid, x.reason]), [[false, FRONT_TOP]]);
});
