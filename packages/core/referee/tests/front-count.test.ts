// Counting push-ups from the front (BOT practice only): full reps count, everything else never does, and ranked rules are
// untouched. Synthetic bodies only (pushup-synth.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrontSession } from '../front-count.ts';
import { checkFrontSetup, frontReady } from '../front-setup.ts';
import { FRONT_BODY, FRONT_LEGS, FRONT_SHALLOW, KNEES_ON_FLOOR } from '../front.ts';
import { MIN_REP_MS, TOO_FAST } from '../engine.ts';
import { createSession } from '../session.ts';
import { setupPassed } from '../setup.ts';
import { pickPrompt } from '../prompt.ts';
import { whyBreakdown, WHY_TIP_FRONT } from '../explain.ts';
import { dropout, stressVariants } from '../stress.ts';
import { pushup } from '../exercises/index.ts';
import type { Frame, Joint } from '../types.ts';
import { ASPECT, FRONT_CAMS, frontMove, frontSet, NOT_PUSHUPS, set, type FrontCam, type Shape, type Tempo } from './pushup-synth.ts';

const at = (c: FrontCam) => `${c.dist} m away, ${c.height} m high`;
function play(frames: readonly Frame[]) {
  const s = createFrontSession(ASPECT);
  const lives = frames.map((f) => ({ t: f.t, ...s.push(f) }));
  return { lives, r: s.finish() };
}
const counted = (frames: readonly Frame[]) => play(frames).r.reps.filter((x) => x.valid).length;
const reasons = (frames: readonly Frame[]) => play(frames).r.reps.map((x) => x.reason);
const half = (frames: Frame[]) => frames.filter((_, i) => i % 2 === 0); // 15 fps
const without = (frames: Frame[], joint: Joint) => frames.map((f) => { const [x, y, z] = f.j[joint]!; return { t: f.t, j: { ...f.j, [joint]: [x, y, z, 0.2] } } as Frame; });

test('full push-ups from the front count exactly: any height and distance, 30 and 15 fps, 1.2 s to 3 s', () => {
  for (const cam of FRONT_CAMS) for (const tempo of [{}, { bottom: 90 }, { secs: 1.2, rest: 0 }, { secs: 3 }] as Tempo[]) {
    const f = frontSet(5, undefined, cam, tempo);
    assert.equal(counted(f), 5, `${at(cam)} ${JSON.stringify(tempo)}`);
    assert.equal(counted(half(f)), 5, `15 fps, ${at(cam)} ${JSON.stringify(tempo)}`);
  }
});

test('landmarks missing: 10% still counts exactly, more can only count less', () => {
  for (const cam of FRONT_CAMS) for (const seed of [1, 2, 3]) {
    assert.equal(counted(dropout(frontSet(4, undefined, cam), 0.1, seed)), 4, at(cam));
    for (const p of [0.15, 0.2, 0.3]) assert.ok(counted(dropout(frontSet(4, undefined, cam), p, seed)) <= 4, `${p}, ${at(cam)}`);
  }
});

test('landmarks missing: two bounces never join into one slow rep', () => {
  for (const cam of FRONT_CAMS) for (const seed of [1, 3, 6, 12]) for (const p of [0.1, 0.15, 0.2, 0.3]) for (const [secs, rest] of [[0.6, 0], [0.7, 0.6], [0.5, 0.3]]) {
    assert.equal(counted(dropout(frontSet(5, undefined, cam, { secs, rest }), p, seed)), 0, `${secs} s, rest ${rest}, dropout ${p}, seed ${seed}, ${at(cam)}`);
  }
});

test('knees on the floor: 0 counted, each one told at once', () => {
  for (const cam of FRONT_CAMS) for (const legs of ['knees', 'knees_feet_up'] as const) {
    const { lives, r } = play(frontSet(4, () => ({ legs }), cam));
    assert.equal(r.reps.filter((x) => x.valid).length, 0, `${legs}, ${at(cam)}`);
    if (lives.some((l) => l.legsHidden)) continue; // feet up out of the picture: told that instead
    assert.deepEqual(r.reps.map((x) => x.reason), Array(4).fill(KNEES_ON_FLOOR), `${legs}, ${at(cam)}`);
    assert.ok(r.reps[0].at_ms! < 2300, 'before the bottom of the rep');
  }
});

test('half reps: 0 counted, "not deep enough"', () => {
  for (const cam of FRONT_CAMS) for (const bottom of [110, 120, 130]) {
    assert.deepEqual(reasons(frontSet(4, undefined, cam, { bottom })), Array(4).fill(FRONT_SHALLOW), `${bottom} degrees, ${at(cam)}`);
  }
});

test('bounces shorter than MIN_REP_MS (800 ms): 0 counted, also back to back, the first of a set, and at 15 fps', () => {
  assert.equal(MIN_REP_MS, 800);
  for (const cam of FRONT_CAMS) for (const secs of [0.4, 0.5, 0.6, 0.7, 0.75]) for (const rest of [0, 0.6]) {
    const f = frontSet(5, undefined, cam, { secs, rest });
    assert.equal(counted(f), 0, `${secs} s, rest ${rest}, ${at(cam)}`);
    assert.equal(counted(half(f)), 0, `15 fps, ${secs} s, rest ${rest}, ${at(cam)}`);
  }
  assert.ok(reasons(frontSet(3, undefined, FRONT_CAMS[5], { secs: 0.6, rest: 0.6 })).every((x) => x === TOO_FAST));
});

test('idle and other movements: 0 counted', () => {
  for (const cam of FRONT_CAMS) for (const name of Object.keys(NOT_PUSHUPS)) assert.equal(counted(frontMove(name, cam)), 0, `${name}, ${at(cam)}`);
});

test('sagging or piked hips: 0 counted', () => {
  for (const cam of FRONT_CAMS) for (const shape of [{ sag: 0.2 }, { pike: 0.2 }] as Shape[]) {
    assert.deepEqual(reasons(frontSet(3, () => shape, cam)), Array(3).fill(FRONT_BODY), `${JSON.stringify(shape)}, ${at(cam)}`);
  }
});

test('legs hidden: nothing counts and it says exactly what to do; one knee or foot is enough to be "hidden"', () => {
  assert.equal(FRONT_LEGS, 'Raise your phone so I can see your legs');
  const full = frontSet(3);
  const sets = [/knee|ankle|heel|foot/, /knee/, /ankle|heel|foot/].map((hide) => frontSet(3, undefined, { hide }));
  for (const f of [...sets, ...(['left_knee', 'right_knee', 'left_ankle', 'right_ankle'] as Joint[]).map((j) => without(full, j))]) {
    const { lives, r } = play(f);
    assert.equal(r.reps.filter((x) => x.valid).length, 0);
    const end = lives[lives.length - 1];
    assert.equal(end.legsHidden, FRONT_LEGS);
    assert.ok(end.countingPaused);
    assert.ok(r.pausedMs! > 3000);
  }
  // Outside the picture, but the pose model still guesses them with high confidence.
  const below = full.map((f) => ({ t: f.t, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, /ankle/.test(k) ? [l![0], 1.1, 0, 0.95] : l])) as Frame['j'] }));
  assert.equal(counted(below), 0);
  // Seen again: counting goes on by itself.
  const later = frontSet(3).map((f) => ({ ...f, t: f.t + full[full.length - 1].t + 33 }));
  assert.equal(counted([...sets[0], ...later]), 3);
});

test('legs lost during the reps: those reps do not count', () => {
  const f = frontSet(4);
  // Rep 2 runs from 3.7 s to 5.3 s.
  const gap = f.map((x) => (x.t > 4000 && x.t < 5000 ? without([x], 'left_knee')[0] : x));
  assert.equal(counted(gap), 3);
});

test('side-on in a front-view set: nothing counts, told to face the phone', () => {
  const { lives, r } = play(set(4));
  assert.equal(r.reps.length, 0);
  assert.ok(lives[lives.length - 1].countingPaused);
  assert.ok(lives.some((l) => l.sideHint?.startsWith('Face the phone')));
});

test('noise, dropout, uneven fps, mirror, tempo: negatives stay 0, full sets never count more', () => {
  for (const cam of FRONT_CAMS) {
    for (const [name, f, max] of [
      ['knees', frontSet(4, () => ({ legs: 'knees' }), cam), 0], ['half', frontSet(4, undefined, cam, { bottom: 125 }), 0],
      ['bounce', frontSet(4, undefined, cam, { secs: 0.55, rest: 0.3 }), 0], ['full', frontSet(4, undefined, cam), 4],
    ] as [string, Frame[], number][]) for (const v of stressVariants(f, ASPECT)) assert.ok(counted(v.frames) <= max, `${name} ${v.kind}, ${at(cam)}`);
  }
});

test('the same set twice gives the same result', () => {
  const f = dropout(frontSet(5), 0.1, 2);
  assert.deepEqual(play(f).r, play(f).r);
});

test('ranked rules are not touched: createSession still counts nothing from the front', () => {
  for (const cam of FRONT_CAMS) {
    const s = createSession(pushup, ASPECT);
    for (const f of frontSet(3, undefined, cam)) s.push(f);
    assert.equal(s.finish().reps.filter((x) => x.valid).length, 0, at(cam));
  }
});

test('start position and camera checks: ready only in position with the legs in view', () => {
  const top = (cam: FrontCam) => frontSet(1, undefined, cam).slice(0, 20);
  for (const cam of FRONT_CAMS) {
    assert.equal(frontReady(top(cam), ASPECT), true, at(cam));
    assert.ok(setupPassed(checkFrontSetup(top(cam), { aspect: ASPECT, phoneMotion: null })), at(cam));
  }
  const hidden = top({ hide: /knee|ankle|heel|foot/ });
  assert.equal(frontReady(hidden, ASPECT), false);
  assert.equal(frontReady(set(1).slice(0, 20), ASPECT), false);
  assert.equal(frontReady([], ASPECT), null);
  const say = (frames: Frame[], stage: 'setup' | 'position') => pickPrompt({ stage, front: true, floor: true, lost: false, readyText: 'Good',
    checks: checkFrontSetup(frames, { aspect: ASPECT, phoneMotion: null }), sideOn: stage === 'position' ? frontReady(frames, ASPECT) : null }).text;
  assert.equal(say(hidden, 'setup'), FRONT_LEGS);
  assert.equal(say(hidden, 'position'), FRONT_LEGS);
  assert.equal(say(top({}), 'setup'), 'Good');
  assert.equal(say(top({}), 'position'), 'Good. Hold still');
  assert.equal(say(set(1).slice(0, 20), 'setup'), 'Face the phone');
  assert.match(say(frontMove('stand', FRONT_CAMS[8]).slice(-20), 'position'), /push-up position|whole body|legs/);
});

test('result screen: front words, no side-on advice', () => {
  const { r } = play([...frontSet(2, () => ({ legs: 'knees' }))]);
  const why = whyBreakdown(r.reps, 5000, true)!;
  assert.equal(why.tip, WHY_TIP_FRONT);
  assert.ok(why.lines.some((l) => l.kind === 'knees' && l.n === 2));
  assert.ok(!JSON.stringify(why).includes('side-on'));
});
