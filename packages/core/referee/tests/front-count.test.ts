// Counting push-ups from the front (BOT practice only): full reps count, everything else never does, and ranked rules are
// untouched. Synthetic bodies only (pushup-synth.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frontNeed } from '../front-read.ts';
import { checkFrontSetup, frontReady } from '../front-setup.ts';
import { FRONT_BODY, FRONT_SHALLOW, KNEES_ON_FLOOR } from '../front.ts';
import { MIN_REP_MS, TOO_FAST } from '../engine.ts';
import { createSession } from '../session.ts';
import { setupPassed } from '../setup.ts';
import { pickPrompt } from '../prompt.ts';
import { whyBreakdown, WHY_TIP_FRONT } from '../explain.ts';
import { dropout, stressVariants } from '../stress.ts';
import { pushup } from '../exercises/index.ts';
import type { Frame } from '../types.ts';
import { ASPECT, FRONT_CAMS, frontMove, frontSet, NOT_PUSHUPS, PHONE_CAMS, set, type FrontCam, type Tempo } from './pushup-synth.ts';
import { at, counted, every, half, LEGS, play, reasons, UNSEEN } from './front-help.ts';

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

test('low hips count in practice; a body folded at the hips does not', () => {
  for (const cam of FRONT_CAMS) {
    assert.deepEqual(reasons(frontSet(3, () => ({ sag: 0.2 }), cam)), [null, null, null], `low hips, ${at(cam)}`);
    assert.deepEqual(reasons(frontSet(3, () => ({ pike: 0.45 }), cam)), Array(3).fill(FRONT_BODY), `folded, ${at(cam)}`);
  }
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

test('start position and camera checks: ready in position with the arms in view, legs or not', () => {
  const top = (cam: FrontCam) => frontSet(1, undefined, cam).slice(0, 20);
  for (const cam of FRONT_CAMS) {
    assert.equal(frontReady(top(cam), ASPECT), true, at(cam));
    assert.ok(setupPassed(checkFrontSetup(top(cam), { aspect: ASPECT, phoneMotion: null })), at(cam));
  }
  for (const base of PHONE_CAMS) for (const o of Object.values(UNSEEN)) assert.equal(frontReady(top({ ...base, ...o }), base.aspect!), true, at(base));
  const hidden = top({ hide: LEGS });
  assert.equal(frontReady(hidden, ASPECT), true);
  assert.equal(frontReady(set(1).slice(0, 20), ASPECT), false);
  assert.equal(frontReady([], ASPECT), null);
  for (const m of ['stand', 'sit', 'squats']) for (const cam of FRONT_CAMS) assert.notEqual(frontReady(frontMove(m, cam, 2, false).slice(-20), ASPECT), true, `${m}, ${at(cam)}`);
  const say = (frames: Frame[], stage: 'setup' | 'position') => pickPrompt({ stage, front: true, need: frontNeed(frames, ASPECT), floor: true, lost: false, readyText: 'Good',
    checks: checkFrontSetup(frames, { aspect: ASPECT, phoneMotion: null }), sideOn: stage === 'position' ? frontReady(frames, ASPECT) : null }).text;
  for (const f of [hidden, top({})]) { assert.equal(say(f, 'setup'), 'Good'); assert.equal(say(f, 'position'), 'Good. Hold still'); }
  assert.match(say(set(1).slice(0, 20), 'setup'), /^Face the phone/);
});

test('result screen: front words, no side-on advice', () => {
  const { r } = play([...frontSet(2, () => ({ legs: 'knees' }))]);
  const why = whyBreakdown(r.reps, 5000, true)!;
  assert.equal(why.tip, WHY_TIP_FRONT);
  assert.ok(why.lines.some((l) => l.kind === 'knees' && l.n === 2));
  assert.ok(!JSON.stringify(why).includes('side-on'));
  // Every rep counted, but the legs were not seen: said on the result screen too.
  const all = whyBreakdown(play(frontSet(3, undefined, { hide: LEGS })).r.reps, 0, true)!;
  assert.deepEqual([all.title, all.lines.map((l) => l.text)], ['3 counted', ['3 reps counted. Legs not checked']]);
  assert.equal(whyBreakdown(play(frontSet(3)).r.reps, 0, true), null);
});
