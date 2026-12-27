// Push-ups from the front with the legs not (clearly) seen, a slow camera, a phone too close, and what is said while waiting:
// a real phone in front of the head. Synthetic bodies only (pushup-synth.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frontNeed, type FrontNeed } from '../front-read.ts';
import { checkFrontSetup, frontReady } from '../front-setup.ts';
import { FRONT_BACK, KNEES_ON_FLOOR, LEGS_NOT_CHECKED } from '../front.ts';
import { NEW_PROMPT, pickPrompt, PROMPT_NAG_MS, stepPrompt } from '../prompt.ts';
import { dropout, stressVariants } from '../stress.ts';
import { pushup } from '../exercises/index.ts';
import type { Frame, Joint } from '../types.ts';
import { ASPECT, FRONT_CAMS, frontMove, frontSet, NOT_PUSHUPS, PHONE_CAMS, set, type FrontCam } from './pushup-synth.ts';
import { ALL_CAMS, at, counted, every, half, LOWER, play, reasons, UNSEEN, without } from './front-help.ts';

test('legs missing or wrongly guessed: full reps count, labelled "Legs not checked"', () => {
  for (const base of ALL_CAMS) for (const [name, o] of Object.entries(UNSEEN)) {
    const cam = { ...base, ...o };
    const { r, lives } = play(frontSet(3, undefined, cam), base.aspect);
    assert.deepEqual(r.reps.map((x) => [x.valid, x.reason]), Array(3).fill([true, LEGS_NOT_CHECKED]), `${name}, ${at(base)}`);
    assert.ok(lives.every((l) => !l.countingPaused && l.missing === null && l.banner === null), `${name}, ${at(base)}`);
    assert.equal(r.approximate, true);
  }
  // Legs clearly seen: really checked, no label.
  for (const cam of FRONT_CAMS) assert.deepEqual(reasons(frontSet(3, undefined, cam)), [null, null, null], at(cam));
});

test('legs missing or wrongly guessed: half reps, bounces, standing, sitting and other movements count 0', () => {
  // An unsure guess is ignored, so the four kinds give one result (next test): two are enough here, from everywhere.
  for (const base of ALL_CAMS) for (const name of ['legs missing', 'legs and hips missing']) {
    const cam = { ...base, ...UNSEEN[name] };
    for (const bottom of [110, 125]) assert.equal(counted(frontSet(3, undefined, cam, { bottom }), base.aspect), 0, `${bottom} degrees, ${name}, ${at(base)}`);
    for (const [secs, rest] of [[0.5, 0], [0.6, 0.5], [0.7, 0]]) assert.equal(counted(frontSet(4, undefined, cam, { secs, rest }), base.aspect), 0, `${secs} s, ${name}, ${at(base)}`);
    for (const move of Object.keys(NOT_PUSHUPS)) for (const fromTop of [true, false]) {
      // Dips sitting on the floor look the same from the arms alone: only seen hips tell them apart (KNOWN LIMIT, below).
      if (move.includes('dips') && name !== 'legs missing') continue;
      assert.equal(counted(frontMove(move, cam, 9, fromTop), base.aspect), 0, `${move}, ${name}, ${at(base)}`);
    }
  }
});

test('an unsure leg guess changes nothing: same reps as with the legs missing', () => {
  for (const base of [FRONT_CAMS[1], FRONT_CAMS[6], PHONE_CAMS[1], PHONE_CAMS[8]]) {
    const plays: ((c: FrontCam) => Frame[])[] = [(c) => frontSet(3, undefined, c), (c) => frontSet(3, () => ({ legs: 'knees' }), c), (c) => frontSet(3, undefined, c, { bottom: 115 }),
      ...Object.keys(NOT_PUSHUPS).map((m) => (c: FrontCam) => frontMove(m, c, 6))];
    for (const make of plays) {
      const reps = (o: Partial<FrontCam>) => play(make({ ...base, ...o }), base.aspect).r.reps;
      const none = reps(UNSEEN['legs and hips missing']);
      for (const name of ['guessed too high', 'guessed too low']) assert.deepEqual(reps(UNSEEN[name]), none, `${name}, ${at(base)}`);
      assert.deepEqual(reps(UNSEEN['knees guessed on the floor']), reps(UNSEEN['legs missing']), at(base));
    }
  }
});

test('KNOWN LIMIT: dips sitting on the floor count when the hips are not seen either', () => {
  const dips = (cam: FrontCam, fromTop: boolean) => counted(frontMove('sitting, dips with the hands on the floor', cam, 9, fromTop));
  assert.equal(dips(FRONT_CAMS[1], false), 0);
  assert.ok(dips({ ...FRONT_CAMS[1], hide: LOWER }, false) > 0);
  assert.equal(dips({ ...FRONT_CAMS[1], hide: LOWER }, true), 0, 'sitting down after a push-up position: told apart');
});

test('knee push-ups with only the knees clearly seen (feet behind them): 0 counted', () => {
  for (const cam of ALL_CAMS) for (const legs of ['knees', 'knees_feet_up'] as const) {
    assert.deepEqual(play(frontSet(3, () => ({ legs }), { ...cam, hide: /ankle|heel|foot/ }), cam.aspect).r.reps.map((x) => [x.valid, x.reason]), Array(3).fill([false, KNEES_ON_FLOOR]), `${legs}, ${at(cam)}`);
  }
});

test('low camera speed: 10 and 7.5 results a second still count full reps, and nothing else', () => {
  for (const base of ALL_CAMS) for (const o of [{}, { hide: LOWER }]) for (const n of [3, 4]) {
    const cam = { ...base, ...o }, msg = `${30 / n} fps, ${at(base)}`;
    assert.equal(counted(every(n, frontSet(4, undefined, cam)), base.aspect), 4, msg);
    assert.equal(counted(every(n, frontSet(3, undefined, cam, { bottom: 120 })), base.aspect), 0, msg);
    for (const [secs, rest] of [[0.5, 0], [0.6, 0], [0.7, 0.4], [0.75, 0]]) assert.equal(counted(every(n, frontSet(5, undefined, cam, { secs, rest })), base.aspect), 0, `${secs} s bounce, ${msg}`);
  }
  // One landmark in twenty missing as well.
  for (const cam of ALL_CAMS) assert.equal(counted(every(3, dropout(frontSet(4, undefined, { ...cam, hide: LOWER }), 0.05, 2)), cam.aspect), 4, at(cam));
});

test('too close: "Move the phone back" before the clock and during the set, and nothing counts', () => {
  for (const height of [0.1, 0.3, 0.5]) {
    const cam: FrontCam = { ...PHONE_CAMS[0], dist: 0.55, height, hide: LOWER }, aspect = cam.aspect!;
    const f = frontSet(3, undefined, cam);
    assert.deepEqual(frontNeed(f.slice(0, 15), aspect), { id: 'back', text: 'Move the phone back' });
    assert.equal(frontReady(f.slice(0, 15), aspect), false);
    const { r, lives } = play(f, aspect);
    assert.equal(r.reps.filter((x) => x.valid).length, 0);
    assert.equal(lives.find((l) => l.missing)?.missing?.text, FRONT_BACK);
    assert.ok(lives.find((l) => l.missing)!.t <= 1200);
  }
});

test('never a silent wait: whatever is missing is named within 5 s, and said again every 5 s', () => {
  const top = frontSet(1, undefined, { hide: LOWER }).slice(0, 15);
  const low = (...js: Joint[]) => js.reduce((f, j) => without(f, j), top);
  const cases: [Frame[], FrontNeed['id'], string][] = [
    [low('left_wrist'), 'arms', "I can't see your left hand"], [low('left_wrist', 'right_wrist'), 'arms', "I can't see your hands"],
    [low('right_elbow'), 'arms', "I can't see your right elbow"],
    [frontSet(1, undefined, { dist: 5, zoom: 0.7 }).slice(0, 15), 'closer', 'Come closer'],
    [set(1).slice(0, 15), 'face', 'Face the phone: put it in front of your head'],
    [frontMove('stand', {}, 1, false), 'pushup', 'Get into push-up position, hands on the floor'],
    [frontMove('lying on the floor', { hide: LOWER }, 1, false), 'lock', 'Straighten your arms'],
    [top.map((f) => ({ t: f.t, j: {} })), 'enter', 'Step into the picture'],
  ];
  for (const [f, id, text] of cases) {
    assert.deepEqual(frontNeed(f, ASPECT), { id, text });
    const start = pickPrompt({ stage: 'position', front: true, need: frontNeed(f, ASPECT), floor: true, lost: false, checks: checkFrontSetup(f, { aspect: ASPECT, phoneMotion: null }), sideOn: frontReady(f, ASPECT), readyText: '' });
    assert.equal(start.text, text);
    if (id === 'closer') continue; // far away the counter still works: only asked for before the clock
    // The set runs and the same thing is missing for 6 s.
    const long = Array.from({ length: 180 }, (_, i) => ({ ...f[i % f.length], t: (i * 1000) / 30 }));
    const first = play(long).lives.find((l) => l.missing);
    assert.ok(first && first.t <= 5100, `${text}: said at ${first?.t}`);
    assert.equal(first.missing!.text, text);
  }
  const need: FrontNeed = { id: 'arms', text: "I can't see your left hand" };
  const p = pickPrompt({ stage: 'position', front: true, need, floor: true, lost: false, checks: [], sideOn: false, readyText: '' });
  let state = NEW_PROMPT, said = 0;
  for (let t = 0; t < 60_000; t += 200) { const n = stepPrompt(state, p, t); state = n.state; if (n.say) said++; }
  assert.equal(said, 60_000 / PROMPT_NAG_MS);
});

test('legs missing, poor landmarks: full reps are not lost to noise, swaying back or forward stays 0', () => {
  for (const base of ALL_CAMS) for (const seed of [31, 32]) {
    const cam = { ...base, hide: LOWER, seed }, aspect = base.aspect ?? ASPECT;
    for (const { kind, frames } of stressVariants(frontSet(4, undefined, cam), aspect)) assert.ok([3, 4].includes(counted(frames, aspect)), `${kind}, ${at(base)}`);
    if (base.dist! > 2) continue; // 3 m away the difference is as small as the noise
    for (const move of ['child pose', 'sitting, leaning forward and back']) for (const { kind, frames } of stressVariants(frontMove(move, cam, 9, false), aspect)) assert.equal(counted(frames, aspect), 0, `${move}, ${kind}, ${at(base)}`);
  }
});
