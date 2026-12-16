// Pull-ups and dips (support/cycle.ts), one attempt per full cycle. SYNTHETIC landmark sequences (tests/cycle-synth.ts),
// not recordings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GATE_TIPS, PULLUP_READY_TIP, SUPPORT, createCycleCounter, createSession, DIP_FRONT_TIP, DIP_REASONS, DIP_SUPPORT_TIP, dip, MIN_REP_MS, PULLUP_REASONS, pullup, TOO_FAST, type CycleModel } from '../index.ts';
import { ASPECT, FOUR, run, sequence, show, type Rep } from './cycle-synth.ts';

// ---------- the cause: what the old rules did with 4 clean pull-ups ----------

test('cause: the old elbow-angle rules split 4 slightly noisy front-view pull-ups into many attempts', () => {
  const frames = sequence('pullup', FOUR, { view: 'front', jitter: 0.012, spikes: 0.05 });
  const old = run('pullup', frames, false);
  // Recorded so the PR can say what the old counter did on the same frames; the new one is checked below.
  assert.ok(old.reps.length > 4 || old.reps.filter((r) => r.valid).length < 4, `old: ${show(old.reps)}`);
  const now = run('pullup', frames);
  assert.equal(now.reps.length, 4, show(now.reps));
  assert.ok(now.reps.every((r) => r.valid), show(now.reps));
});

// ---------- pull-ups ----------

for (const view of ['side', 'front', 'back'] as const) {
  test(`pull-up, ${view}: 4 clean reps = exactly 4 counted, 0 extra attempts`, () => {
    const { reps, lives } = run('pullup', sequence('pullup', FOUR, { view }));
    assert.equal(reps.length, 4, show(reps));
    assert.ok(reps.every((r) => r.valid && r.reason === null), show(reps));
    assert.ok(lives.every((l) => l.banner === null), 'no warning on a clean set');
    assert.ok(!lives.some((l) => /Turn sideways/.test(l.banner ?? '')), 'front view is fine');
  });

  test(`pull-up, ${view}: jitter and tracking glitches never add attempts`, () => {
    for (const seed of [1, 2, 3]) {
      const { reps } = run('pullup', sequence('pullup', FOUR, { view, seed, jitter: 0.012, spikes: 0.06 }));
      assert.equal(reps.length, 4, `seed ${seed}: ${show(reps)}`);
      assert.ok(reps.every((r) => r.valid), `seed ${seed}: ${show(reps)}`);
    }
  });
}

test('pull-up: hands hidden by the bar (wrists not seen near the top) still count', () => {
  const { reps } = run('pullup', sequence('pullup', FOUR, { view: 'front', hideWristsNearTop: 0.25, jitter: 0.008 }));
  // The wrists are seen at the dead hang, then lost near the top of every pull: the bar line is remembered.
  assert.equal(reps.length, 4, show(reps));
  assert.ok(reps.every((r) => r.valid), show(reps));
});

test('pull-up: legs not in view still count, with the calm legs tip only', () => {
  const { reps, lives } = run('pullup', sequence('pullup', FOUR, { view: 'front', legsHidden: true }));
  assert.equal(reps.length, 4, show(reps));
  assert.ok(reps.every((r) => r.valid), show(reps));
  assert.ok(lives.every((l) => l.banner === null));
});

test('pull-up: a partial rep (60-90% of the way) = 1 not counted "Chin over the bar"', () => {
  const { reps, trace } = run('pullup', sequence('pullup', [{}, { top: 70 }, {}]));
  assert.equal(reps.length, 3, show(reps));
  assert.deepEqual(reps.map((r) => r.valid), [true, false, true], show(reps));
  assert.equal(reps[1].reason, PULLUP_REASONS.chin);
  assert.equal(trace!.filter((r) => r.state === 'NOT_COUNTED').length, 1);
});

/** Runs with the whole trace kept (the app keeps the last TRACE_FRAMES only). */
function fullTrace<T>(f: () => T): T {
  const c = SUPPORT.PULLUP as { TRACE_FRAMES: number }, keep = c.TRACE_FRAMES;
  c.TRACE_FRAMES = 1e6;
  try { return f(); } finally { c.TRACE_FRAMES = keep; }
}

test('pull-up: small half-moves (under 60% of the way) are silent: no attempt, no "not counted"', () => {
  const { reps, trace } = fullTrace(() => run('pullup', sequence('pullup', [{}, { top: 95 }, { top: 120 }, { top: 140 }, {}])));
  assert.deepEqual(reps.map((r) => r.valid), [true, true], show(reps));
  assert.ok(trace!.some((r) => r.state === 'SILENT' && r.event?.startsWith('silent: too small')), 'traced as SILENT');
});

test('pull-up: just hanging, tiny wobbles, getting on and off, swinging at the hang = 0 attempts shown', () => {
  const wobble: Rep = { top: 155, up: 0.3, down: 0.3, hold: 0, rest: 0.2 };
  for (const view of ['side', 'front'] as const) {
    for (const seed of [1, 2, 3]) {
      const cam = { view, seed, jitter: 0.012, spikes: 0.06 };
      const still = run('pullup', sequence('pullup', [], cam, { settle: 6 }));
      const wob = run('pullup', sequence('pullup', [wobble, wobble, wobble, wobble], cam));
      const swing = run('pullup', sequence('pullup', [{ top: 165, swing: 0.25 }, { top: 165, swing: 0.25 }], cam));
      const onOff = run('pullup', sequence('pullup', [], cam, { walk: 2, stand: 1, mount: 0.3, settle: 0.4 }));
      for (const [name, r] of [['still', still], ['wobble', wob], ['swing', swing], ['on/off', onOff]] as const) {
        assert.equal(r.reps.length, 0, `${view} ${seed} ${name}: ${show(r.reps)}`);
      }
    }
  }
});

test('pull-up: no attempt starts before READY (still at the hang ~1 s): the tip says "Get ready"', () => {
  // Pulls straight after getting on, without holding the hang: the first pull is ignored, silently.
  const { reps, lives, trace } = fullTrace(() => run('pullup', sequence('pullup', FOUR, {}, { settle: 0.3 })));
  assert.ok(reps.length >= 3 && reps.every((r) => r.valid), show(reps));
  assert.ok(lives.some((l) => l.tip === PULLUP_READY_TIP), 'Get ready tip');
  const firstReady = trace!.findIndex((r) => r.state === 'READY');
  assert.ok(firstReady > 0 && trace!.slice(0, firstReady).every((r) => r.state === 'NOT_READY' || r.state === 'SILENT'));
});

test('pull-up, STRICT return: top reached but no full hang between reps = not counted "Go all the way down", one attempt each', () => {
  // Rep 2 comes down only to elbow 115° and pulls again: rep 2 is "go all the way down", rep 3 counts.
  const { reps } = run('pullup', sequence('pullup', [{}, { bottom: 115 }, {}]), true, { strictReturn: true });
  assert.equal(reps.length, 3, show(reps));
  assert.deepEqual(reps.map((r) => r.valid), [true, false, true], show(reps));
  assert.equal(reps[1].reason, PULLUP_REASONS.hang);
});

test('pull-up: swinging is a tip only, never extra attempts', () => {
  const { reps } = run('pullup', sequence('pullup', FOUR.map(() => ({ swing: 0.18 })), { view: 'side' }));
  assert.equal(reps.length, 4, show(reps));
  assert.ok(reps.every((r) => r.valid), show(reps));
  assert.ok(reps.some((r) => r.reason === PULLUP_REASONS.swing), show(reps));
});

test('pull-up: small shrugs at the hang never start an attempt; 4 reps after them = exactly 4', () => {
  // A dead hang with 3 small shrugs (elbow 170 -> 150 -> 170), then 4 clean reps.
  const shrug: Rep = { top: 150, up: 0.4, down: 0.4, hold: 0 };
  assert.equal(run('pullup', sequence('pullup', [shrug, shrug, shrug])).reps.length, 0);
  const { reps } = run('pullup', sequence('pullup', [shrug, shrug, shrug, ...FOUR]));
  assert.deepEqual(reps.map((r) => r.valid), [true, true, true, true], show(reps));
});

test('pull-up: a long jittery hold at the top stays one attempt', () => {
  for (const view of ['side', 'front'] as const) {
    const { reps } = run('pullup', sequence('pullup', [{}, { hold: 0.8 }, {}, {}], { view, jitter: 0.01 }));
    assert.deepEqual(reps.map((r) => r.valid), [true, true, true, true], `${view}: ${show(reps)}`);
  }
});

test('pull-up, STRICT return: half return, then a short pull right after = ONE "not counted" (fails within 1.5 s merge)', () => {
  const { reps, trace } = run('pullup', sequence('pullup', [{}, { bottom: 140, rest: 0.1, down: 0.5 }, { top: 60, up: 0.3, down: 1 }, {}]), true, { strictReturn: true });
  assert.deepEqual(reps.map((r) => r.reason), [null, PULLUP_REASONS.hang, null], show(reps));
  assert.ok(trace!.some((r) => r.event === 'silent: merged with the last fail'));
});

test('pull-up: standing under the bar, jumping up and dropping off make no attempts', () => {
  const { reps } = run('pullup', sequence('pullup', [], { view: 'front' }, { walk: 3, stand: 2, settle: 3 }));
  assert.equal(reps.length, 0, show(reps));
});

test('pull-up: before hanging, the tip says why it has not started (arms not up)', () => {
  const { lives } = run('pullup', sequence('pullup', [], { view: 'front' }, { stand: 2 }));
  assert.ok(lives.slice(10, 50).some((l) => l.tip === GATE_TIPS.armsPullup), 'arms tip while standing');
});

test('pull-up: a quick full rep is judged, never silently dropped', () => {
  const quick: Rep[] = [{ rest: 0 }, { up: 0.45, hold: 0, down: 0.45 }, {}];
  const { reps } = run('pullup', sequence('pullup', quick));
  assert.equal(reps.length, 3, show(reps));
});

test('cycle counter: too fast reps follow the server rule (0.8 s between rep ends)', () => {
  // A scripted signal (no landmarks): hang, then cycles of the given length. Checks the rule itself, since a
  // synthetic body cannot do a full pull-up in under 0.8 s through the smoothing.
  assert.ok(MIN_REP_MS === 800);
  let x = 0;
  const model: CycleModel = {
    kind: 'pullup', reset() {},
    push: () => ({
      progress: x, full: x >= 1, lockout: x <= 0.1, inPosition: true, handsMoved: false, view: 'side', source: '2d',
      inferred: false, swingX: null, partsSeen: true,
      nums: { disp: null, top: 1, arm: null, nose: null, elbow: null, unit: 1, axis: 0, base: null, width: null },
    }),
  };
  const c = createCycleCounter(pullup, model, { MIN_REP_MS, TOO_FAST }, (f) => f as never);
  const evs: { valid: boolean; reason: string | null }[] = [];
  let t = 0;
  // A still body in the picture (shoulders, hips): the session's arming needs a seen, steady body of sensible size.
  const j = { left_shoulder: [0.4, 0.3, 0, 0.95], right_shoulder: [0.6, 0.3, 0, 0.95], left_hip: [0.42, 0.6, 0, 0.95], right_hip: [0.58, 0.6, 0, 0.95] };
  const step = (v: number, ms: number) => { for (let k = 0; k < ms; k += 33) { x = v; const e = c.push({ t, j } as never); if (e) evs.push(e); t += 33; } };
  step(0, 1500); // hang: gate opens, start position
  const cycle = (ms: number, rest: number) => { step(0.6, ms * 0.25); step(1.1, ms * 0.25); step(0.6, ms * 0.25); step(0, ms * 0.25); step(0, rest); };
  // Rep 2 ends about 0.65 s after rep 1 (too fast); rep 3 comes after a normal rest.
  cycle(1600, 0); cycle(350, 1000); cycle(1600, 500);
  assert.equal(evs.length, 3, JSON.stringify(evs));
  assert.deepEqual(evs.map((e) => e.valid), [true, false, true], JSON.stringify(evs));
  assert.equal(evs[1].reason, TOO_FAST);
});

test('pull-up: "Save landmarks" cues and trace are filled', () => {
  const { cues, trace } = run('pullup', sequence('pullup', FOUR, { view: 'front' }));
  const pc = cues.filter((c) => 'kind' in c && c.kind === 'pullup');
  assert.equal(pc.length, 4);
  assert.ok(pc.every((c) => 'dispMax' in c && c.dispMax !== null && c.dispMax >= SUPPORT.PULLUP.TOP && c.axis !== null && c.unit !== null), JSON.stringify(pc));
  assert.ok(trace && trace.length > 100 && trace.some((r) => r.event?.startsWith('judged')));
});

// ---------- dips ----------

for (const view of ['side', 'front'] as const) {
  test(`dip, ${view}: 4 clean dips = exactly 4 counted, 0 extra attempts`, () => {
    const { reps, lives } = run('dip', sequence('dip', FOUR, { view }));
    assert.equal(reps.length, 4, show(reps));
    assert.ok(reps.every((r) => r.valid && r.reason === null), show(reps));
    assert.ok(lives.every((l) => l.banner === null), 'no warning');
    if (view === 'front') assert.ok(lives.some((l) => l.tip === DIP_FRONT_TIP), 'front tip');
  });

  test(`dip, ${view}: jitter and glitches never add attempts`, () => {
    for (const seed of [1, 2, 3]) {
      const { reps } = run('dip', sequence('dip', FOUR, { view, seed, jitter: 0.012, spikes: 0.06 }));
      // Never a phantom "not counted". Side view: exactly 4. Front view under this heavy noise the depth signal
      // drifts while holding still (shoulder-width correction), so READY can come late and the first dip is missed:
      // silently, never as a fail. Known limit of the front view, kept visible here.
      assert.ok(reps.every((r) => r.valid), `seed ${seed}: ${show(reps)}`);
      if (view === 'side') assert.equal(reps.length, 4, `seed ${seed}: ${show(reps)}`);
      else assert.ok(reps.length >= 3 && reps.length <= 4, `seed ${seed}: ${show(reps)}`);
    }
  });
}

test('dip: depth rules (partial 60-90% not counted, gray zone counted with a tip, smaller silent, full clean)', () => {
  // elbow 90 = full; 106 = over MIN_DEPTH (gray zone); 120 = about 70% (not counted); 135, 160 = under 60% (silent).
  const { reps } = run('dip', sequence('dip', [{}, { top: 106 }, { top: 120 }, { top: 135 }, { top: 160 }, {}]));
  assert.equal(reps.length, 4, show(reps));
  assert.deepEqual(reps.map((r) => r.valid), [true, true, false, true], show(reps));
  assert.equal(reps[1].reason, DIP_REASONS.partial);
  assert.equal(reps[2].reason, DIP_REASONS.shallow);
});

test('dip, STRICT return: no lockout between dips = not counted "Lock out", one attempt each', () => {
  const { reps } = run('dip', sequence('dip', [{}, { bottom: 130 }, {}]), true, { strictReturn: true });
  assert.equal(reps.length, 3, show(reps));
  assert.deepEqual(reps.map((r) => r.valid), [true, false, true], show(reps));
  assert.equal(reps[1].reason, DIP_REASONS.lockout);
});

test('dip: legs and hips hidden still count', () => {
  const { reps } = run('dip', sequence('dip', FOUR, { view: 'side', legsHidden: true }));
  assert.equal(reps.length, 4, show(reps));
  assert.ok(reps.every((r) => r.valid), show(reps));
});

test('dip: walking about, getting onto the bars and stepping off make no attempts', () => {
  const { reps, lives } = run('dip', sequence('dip', [], { view: 'side' }, { walk: 3, stand: 2, settle: 3 }));
  assert.equal(reps.length, 0, show(reps));
  assert.ok(lives.some((l) => l.tip === DIP_SUPPORT_TIP || l.inPosition === false || l.inPosition === null));
});

test('dip: "Save landmarks" cues per dip', () => {
  const { cues } = run('dip', sequence('dip', FOUR, { view: 'front' }));
  const dc = cues.filter((c) => 'kind' in c && c.kind === 'dip');
  assert.equal(dc.length, 4);
  assert.ok(dc.every((c) => 'peak' in c && c.peak >= 1));
});

// ---------- the phone app keeps the old rules ----------

test('without support checks (phone app) pull-up and dip keep the old elbow-angle counter', () => {
  const frames = sequence('dip', FOUR, { view: 'side', jitter: 0.002 });
  const s = createSession(dip, ASPECT);
  for (const f of frames) s.push(f);
  assert.equal(s.trace, null, 'no cycle counter');
});

// ---------- GENEROUS return (the default): the same sequences ----------

test('pull-up, generous return (default): no full hang between reps still counts each rep once', () => {
  assert.equal(SUPPORT.TRACK.RETURN_STRICT, false, 'generous is the default');
  const { reps } = run('pullup', sequence('pullup', [{}, { bottom: 115 }, {}]));
  assert.deepEqual(reps.map((r) => r.valid), [true, true, true], show(reps));
});

test('pull-up, generous return: half return then a short pull = the full rep counts, the short pull is ONE "not counted" at most', () => {
  const { reps } = run('pullup', sequence('pullup', [{}, { bottom: 140, rest: 0.1, down: 0.5 }, { top: 60, up: 0.3, down: 1 }, {}]));
  assert.ok(reps.length >= 3 && reps.length <= 4, show(reps));
  assert.ok(reps.filter((r) => !r.valid).length <= 1, show(reps));
  assert.deepEqual([reps[0].valid, reps[1].valid, reps.at(-1)!.valid], [true, true, true], show(reps));
});

test('dip, generous return (default): no full lockout between dips still counts each dip once', () => {
  const { reps } = run('dip', sequence('dip', [{}, { bottom: 130 }, {}]));
  assert.deepEqual(reps.map((r) => r.valid), [true, true, true], show(reps));
});
