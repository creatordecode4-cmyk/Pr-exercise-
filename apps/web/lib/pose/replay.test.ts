// A saved "Save landmarks" file must replay to the same counts as the live session that saved it (synthetic sets).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as referee from '../../../../packages/core/referee/index.ts';
import { landmarkFile } from './landmarkFile.ts';
import { scenario } from '../../../../packages/core/referee/tests/rep-synth.ts';
import { CAMS, cameraSet } from '../../../../packages/core/referee/tests/cycle-cam.ts';

const JUDGE = referee.APP_JUDGE;

/** The web's flow: the session is made at the 3-2-1 (warm-up), goes live at "Go", light samples, a manual arm press. */
function live(id: string, frames: referee.Frame[], aspect: number, at: { warm: number; go: number; arm?: number; dark?: number }) {
  const s = referee.createSession(referee.REFEREES[id], aspect, JUDGE);
  const t0 = frames[0].t;
  const light: { t: number; on: { backlit: boolean; dark: boolean } }[] = [];
  let made = false, isLive = false, pressed = false, warmT = 0, goT = 0;
  for (const f of frames) {
    const rel = f.t - t0;
    if (rel % 500 < 34) {
      const on = { backlit: false, dark: at.dark !== undefined && rel >= at.dark };
      light.push({ t: f.t, on });
      if (made) s.setLight(on);
    }
    // As the web does: made on the frame the 3-2-1 starts (and judges it); "Go" after judging that frame.
    if (!made && rel >= at.warm) { made = true; warmT = f.t; s.warmUp(); if (light.length) s.setLight(light[light.length - 1].on); }
    if (!made) continue;
    if (at.arm !== undefined && !pressed && rel >= at.arm) { pressed = true; s.armNow(); }
    s.push(f);
    if (!isLive && rel >= at.go) { isLive = true; goT = f.t; s.goLive(); }
  }
  const out = s.finish();
  const counted = out.reps.filter((r) => r.valid).length;
  const abs = (ms: number) => t0 + ms;
  const text = landmarkFile(frames, {
    exercise: id, aspect, savedAt: new Date('2026-12-16T10:00:00Z'),
    light: light.map((l) => ({ mean: 0.5, person: 0.5, ring: 0.5, contrast: 0, ...l, lift: false } as never)),
    session: {
      options: JUDGE, version: referee.REFEREE_VERSION, commit: 'test', warmFrom: warmT, liveFrom: goT,
      // A press lands between two frames.
      events: at.arm !== undefined ? [{ t: abs(at.arm) - 1, kind: 'manual_arm' }] : [], decisions: s.decisions, counted, attempts: out.reps.length,
    },
  });
  return { counted, attempts: out.reps.length, decisions: s.decisions, text };
}

const cases: [string, () => { frames: referee.Frame[]; aspect: number; at: Parameters<typeof live>[3] }][] = [
  ['pushup', () => ({ frames: scenario('push', [{ getIn: 1.5 }, { hold: 0.3 }, { reps: Array(6).fill(80) }, { reps: [96, 96] }]), aspect: 16 / 9, at: { warm: 1000, go: 2500 } })],
  ['squat', () => ({ frames: scenario('squat', [{ getIn: 1.5 }, { hold: 0.2 }, { reps: Array(5).fill(90) }, { wobble: 2 }, { reps: [116, 150] }]), aspect: 16 / 9, at: { warm: 500, go: 1500 } })],
  ['reverse_lunge', () => ({ frames: scenario('lunge', [{ hold: 1 }, { reps: Array(4).fill(90) }]), aspect: 16 / 9, at: { warm: 0, go: 300 } })],
  ['pullup', () => {
    const pose = CAMS.front.pullup;
    return { frames: cameraSet('pullup', [{}, {}, {}, { top: 140 }], { cam: pose, seed: 2 }), aspect: pose.aspect ?? 9 / 16, at: { warm: 800, go: 1800, arm: 2600, dark: 4000 } };
  }],
];

for (const [id, make] of cases) {
  test(`replay: a saved ${id} file replays to the live session's counts and decisions`, () => {
    const { frames, aspect, at } = make();
    const l = live(id, frames, aspect, at);
    const file = referee.parseLandmarkFile(l.text);
    assert.equal(file.format, 2);
    assert.equal(file.session?.version, referee.REFEREE_VERSION);
    const r = referee.replay(file);
    assert.equal(r.counted, l.counted, referee.formatReplay(r, file.session));
    assert.equal(r.reps.length, l.attempts);
    assert.deepEqual(r.decisions.map((d) => [d.kind, d.reason]), l.decisions.map((d) => [d.kind, d.reason]));
    assert.ok(l.counted > 0, `${id}: the fixture should count something`);
    assert.match(referee.formatReplay(r, file.session), /totals: counted \d+/);
  });
}

test('replay: a format 1 file (no session info) replays from its first frame with the app options', () => {
  const frames = scenario('push', [{ hold: 1 }, { reps: [80, 80, 80] }]);
  const text = landmarkFile(frames, { exercise: 'pushup', aspect: 16 / 9, savedAt: new Date() }).replace('"format":2', '"format":1');
  const r = referee.replay(referee.parseLandmarkFile(text));
  assert.equal(r.counted, 3);
  assert.deepEqual(r.options, referee.APP_JUDGE);
  assert.ok(r.armedAfterMs !== null);
});

test('replay: --exercise overrides the file; bad files say what is wrong', () => {
  const frames = scenario('push', [{ hold: 1 }, { reps: [80, 80] }]);
  const file = referee.parseLandmarkFile(landmarkFile(frames, { exercise: 'pushup', aspect: 16 / 9, savedAt: new Date() }));
  assert.equal(referee.replay(file, { exercise: 'diamond_pushup' }).exercise, 'diamond_pushup');
  assert.throws(() => referee.replay(file, { exercise: 'nope' }), /unknown exercise "nope"/);
  assert.throws(() => referee.parseLandmarkFile('{'), /not JSON/);
  assert.throws(() => referee.parseLandmarkFile('{"format":9}'), /unknown format/);
  assert.throws(() => referee.parseLandmarkFile('{"format":2,"exercise":"pushup","aspect":1,"frames":[{"t":5,"j":{}},{"t":1,"j":{}}]}'), /backwards/);
  assert.throws(() => referee.parseLandmarkFile('{"format":2,"exercise":"pushup","aspect":1,"frames":[{"t":0,"j":{"nose":[1]}}]}'), /nose/);
});
