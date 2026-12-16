// Counting across the camera rep exercises (#32, "missed reps and late start"). SYNTHETIC stick bodies only
// (rep-synth.ts, cycle-cam.ts): they show the rules work as meant, not that real cameras behave like this.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, REFEREES, plank, pullup, dip, SUPPORT, type Frame } from '../index.ts';
import { scenario, pushBody } from './rep-synth.ts';
import { CASES, SCENARIOS, play } from './counting-report.ts';
import { CAMS, cameraSet } from './cycle-cam.ts';

const why = (r: ReturnType<typeof play>) => r.decisions.map((d) => `${d.at_ms}ms ${d.kind}: ${d.reason}`).join('\n');

for (const c of CASES) {
  for (const [name, mk] of Object.entries(SCENARIOS)) {
    const { segs, want, cam, edit } = mk(c);
    test(`counting, ${c.id}: ${name} -> ${want} counted, ${want} attempts (0 missed, 0 phantom)`, () => {
      const fr = scenario(c.kind, segs, cam);
      const r = play(REFEREES[c.id], edit ? edit(fr) : fr);
      assert.equal(r.reps.filter((x) => x.valid).length, want, why(r));
      assert.equal(r.reps.length, want, why(r));
    });
  }
}

test('counting: the first rep right after getting into position counts, armed within about a second of holding still', () => {
  for (const c of CASES.filter((x) => x.kind !== 'lunge')) {
    const fr = scenario(c.kind, [{ getIn: 1.5 }, { hold: 0.1 }, { reps: [c.deep, c.deep] }, { hold: 1 }]);
    const r = play(REFEREES[c.id], fr);
    assert.equal(r.reps.filter((x) => x.valid).length, 2, `${c.id}\n${why(r)}`);
  }
  // Holding still from the start: counting is armed after the position gate (HOLD_MS) at most.
  for (const c of CASES) {
    const r = play(REFEREES[c.id], scenario(c.kind, [{ hold: 2 }]));
    assert.ok(r.armedAt !== null && r.armedAt <= SUPPORT.POSITION.HOLD_MS + 100, `${c.id} armed at ${r.armedAt}`);
  }
});

test('counting: every motion not counted is in the decision log with its reason', () => {
  // Two too-shallow squats and one good one: the log says why the two did not count.
  const r = play(REFEREES.squat, scenario('squat', [{ hold: 1.5 }, { reps: [140, 140, 90] }, { hold: 1 }]));
  const not = r.decisions.filter((d) => d.kind !== 'counted' && d.kind !== 'partial');
  assert.equal(r.reps.filter((x) => x.valid).length, 1, why(r));
  assert.ok(not.length >= 2, why(r));
  assert.ok(not.every((d) => d.reason && d.reason.length > 3), why(r));
});

test('counting: PARTIAL "reject" (strict) does not count reps that never locked out; "tip" (default) counts them with a tip', (t) => {
  const rep = SUPPORT.REP as { PARTIAL: 'tip' | 'reject' };
  t.after(() => { rep.PARTIAL = 'tip'; });
  const frames = scenario('push', [{ hold: 1.5 }, { reps: Array(4).fill(80), secs: 1.3, rest: 0.2, top: 147 }, { hold: 1 }]);
  const soft = play(REFEREES.pushup, frames);
  assert.equal(soft.reps.filter((x) => x.valid).length, 4, why(soft));
  // Noise can lift one of them to the lockout angle; the rest carry the lockout tip.
  assert.ok(soft.reps.filter((x) => x.reason).length >= 3, why(soft));
  rep.PARTIAL = 'reject';
  const strict = play(REFEREES.pushup, frames);
  assert.ok(strict.reps.filter((x) => x.valid).length <= 1, why(strict));
  assert.ok(strict.reps.length >= 3, why(strict));
  assert.ok(strict.decisions.some((d) => d.kind === 'not_counted'), why(strict));
});

test('counting: one bad frame mid-plank does not end the hold', () => {
  const s = createSession(plank, 16 / 9, { support: true, anyAngle: true });
  const body = pushBody(170);
  const to = (b: typeof body, t: number): Frame => ({ t, j: Object.fromEntries(Object.entries(b).map(([k, [x, y]]) => [k, [0.8 + 0.36 * x, 0.8 - 0.36 * y, 0, 0.95]])) as Frame['j'] });
  let held = 0;
  for (let i = 0; i < 30 * 12; i++) {
    const t = i * 1000 / 30;
    const l = s.push(i === 200 ? { t, j: {} } : to(body, t));
    held = Math.max(held, l.valid);
  }
  const plain = createSession(plank, 16 / 9, { support: true, anyAngle: true });
  let base = 0;
  for (let i = 0; i < 30 * 12; i++) base = Math.max(base, plain.push(to(body, i * 1000 / 30)).valid);
  assert.ok(base > 0, 'the synthetic plank counts');
  assert.equal(held, base);
});

for (const [kind, ex] of [['pullup', pullup], ['dip', dip]] as const) {
  test(`counting, ${kind}: 10 clean -> 10; the decision log has every attempt`, () => {
    const pose = CAMS.front[kind];
    const s = createSession(ex, pose.aspect ?? 9 / 16, { support: true, anyAngle: true });
    let armed = false;
    for (const f of cameraSet(kind, Array.from({ length: 10 }, () => ({})), { cam: pose, seed: 1 })) armed = s.push(f).armed || armed;
    const reps = s.finish().reps;
    assert.ok(armed);
    assert.equal(reps.filter((r) => r.valid).length, 10);
    assert.equal(s.decisions.filter((d) => d.kind === 'counted' || d.kind === 'partial').length, 10);
  });
}
