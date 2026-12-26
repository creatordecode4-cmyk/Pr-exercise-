// Push-ups filmed from the front on the phone: nothing is ever counted; knees on the floor are rejected at once with the
// reason, and hidden legs are said. Synthetic bodies only (pushup-synth.ts frontSet).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../session.ts';
import { kneePushup, pushup, squat } from '../exercises/index.ts';
import { KNEES_ON_FLOOR, LEGS_NOT_VISIBLE } from '../front.ts';
import { whyBreakdown } from '../explain.ts';
import { stressVariants } from '../stress.ts';
import type { Exercise, Frame } from '../types.ts';
import { ASPECT, frontSet, set, type FrontCam, type Legs, type Shape } from './pushup-synth.ts';

const CAMS: FrontCam[] = [1.2, 2, 3].flatMap((dist) => [0.1, 0.3, 0.6, 1].map((height) => ({ dist, height })));
const at = (c: FrontCam) => `${c.dist} m away, ${c.height} m high`;
function play(frames: readonly Frame[], ex: Exercise = pushup) {
  const s = createSession(ex, ASPECT);
  const lives = frames.map((f) => ({ t: f.t, ...s.push(f) }));
  return { lives, r: s.finish() };
}
const counted = (frames: readonly Frame[]) => play(frames).r.reps.filter((x) => x.valid).length;

test('front, on the knees: 0 counted, each attempt is rejected with the reason (any height and distance)', () => {
  for (const cam of CAMS) for (const legs of ['knees', 'knees_feet_up'] as const) {
    const { lives, r } = play(frontSet(4, () => ({ legs }), cam));
    assert.deepEqual(r.reps.map((x) => [x.valid, x.reason]), Array(4).fill([false, KNEES_ON_FLOOR]), `${legs}, ${at(cam)}`);
    assert.ok(lives.some((l) => l.banner === KNEES_ON_FLOOR && l.badParts.includes('knee')), `${legs}, ${at(cam)}: banner`);
    assert.ok(lives.every((l) => !l.legsHidden));
  }
});

test('"at once": the rejection comes on the way down, before the bottom of the rep', () => {
  const { r } = play(frontSet(1, () => ({ legs: 'knees' })));
  // 1.5 s at the top, then the bottom of a 1.6 s rep at 2.3 s.
  assert.ok(r.reps[0].at_ms! > 1500 && r.reps[0].at_ms! < 2300, `rejected at ${r.reps[0].at_ms} ms`);
});

test('front, straight legs (also sagging or piked): never called a knee push-up, still not counted', () => {
  for (const cam of CAMS) for (const shape of [{}, { sag: 0.1 }, { pike: 0.2 }] as Shape[]) {
    const { lives, r } = play(frontSet(4, () => shape, cam));
    assert.deepEqual(r.reps, [], `${JSON.stringify(shape)}, ${at(cam)}`);
    assert.ok(lives.every((l) => l.banner !== KNEES_ON_FLOOR), `${JSON.stringify(shape)}, ${at(cam)}`);
    assert.ok(lives[lives.length - 1].countingPaused);
  }
});

test('front, legs not visible: says so, and does not guess about the knees', () => {
  for (const hide of [/knee|ankle|heel|foot/, /ankle|heel|foot/, /hip|knee|ankle|heel|foot/]) for (const legs of ['knees', 'straight'] as Legs[]) {
    const { lives, r } = play(frontSet(3, () => ({ legs }), { hide }));
    assert.deepEqual(r.reps, []);
    assert.equal(lives[lives.length - 1].legsHidden, LEGS_NOT_VISIBLE);
    assert.ok(lives.every((l) => l.banner !== KNEES_ON_FLOOR));
  }
});

test('front, knees put down half way through the set: only those attempts are rejected as knee push-ups', () => {
  const { r } = play(frontSet(4, (k) => ({ legs: k >= 2 ? 'knees' : 'straight' })));
  assert.equal(r.reps.length, 2);
  assert.ok(r.reps.every((x) => !x.valid && x.reason === KNEES_ON_FLOOR));
});

test('side-on after the front: the same reps count as before, and the front adds none', () => {
  const front = frontSet(3, () => ({ legs: 'knees' }));
  const t0 = front[front.length - 1].t + 33;
  const both = [...front, ...set(4).map((f) => ({ ...f, t: f.t + t0 }))];
  const { r } = play(both);
  assert.equal(r.reps.filter((x) => x.valid).length, counted(set(4)));
  assert.deepEqual(r.reps.map((x) => x.rep_no), r.reps.map((_, i) => i + 1));
  const why = whyBreakdown(r.reps, r.pausedMs)!;
  assert.ok(why.lines.some((l) => l.kind === 'knees' && l.n === 3), JSON.stringify(why));
});

test('side-on sets never use the front check; other exercises do not have it', () => {
  for (const legs of ['straight', 'knees', 'knees_feet_up'] as const) {
    const { lives, r } = play(set(4, () => ({ legs })));
    assert.ok(lives.every((l) => l.banner !== KNEES_ON_FLOOR && !l.legsHidden), legs);
    assert.ok(r.reps.every((x) => x.reason !== KNEES_ON_FLOOR));
  }
  for (const ex of [kneePushup, squat]) {
    const { lives } = play(frontSet(3, () => ({ legs: 'knees' })), ex);
    assert.ok(lives.every((l) => l.banner !== KNEES_ON_FLOOR && !l.legsHidden), ex.id);
  }
});

test('240 negative sets (front and side, seeds, camera places, stress): 0 counted', () => {
  let n = 0;
  const none = (frames: readonly Frame[], what: string) => { n++; assert.equal(counted(frames), 0, what); };
  for (const cam of CAMS) for (const seed of [3, 21]) for (const [name, shape, tempo] of [
    ['knees', { legs: 'knees' }, {}], ['feet up', { legs: 'knees_feet_up' }, {}], ['straight', {}, {}], ['sag', { sag: 0.2 }, {}],
    ['half', {}, { bottom: 130 }], ['bounce', {}, { secs: 0.6, rest: 0 }],
  ] as [string, Shape, object][]) none(frontSet(4, () => shape, { ...cam, seed }, tempo), `front ${name}, ${at(cam)}, seed ${seed}`);
  for (const seed of [31, 32, 33, 34, 35, 36, 37, 38]) for (const [name, shape, tempo] of [
    ['knees', { legs: 'knees' }, {}], ['feet up', { legs: 'knees_feet_up' }, {}], ['sag', { sag: 0.2 }, {}], ['pike', { pike: 0.2 }, {}],
    ['half', {}, { bottom: 130 }], ['bounce', {}, { secs: 0.6, rest: 0 }],
  ] as [string, Shape, object][]) none(set(4, () => shape, { seed }, tempo), `side ${name}, seed ${seed}`);
  for (const cam of CAMS.slice(4, 8)) for (const legs of ['knees', 'straight'] as Legs[]) {
    for (const v of stressVariants(frontSet(4, () => ({ legs }), cam), ASPECT)) none(v.frames, `front ${legs} ${v.kind}, ${at(cam)}`);
  }
  assert.equal(n, 240);
});
