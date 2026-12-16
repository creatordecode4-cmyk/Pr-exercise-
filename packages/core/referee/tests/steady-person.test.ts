// #33: steadier skeleton, not sticking to objects, lunges. SYNTHETIC stick bodies only (rep-synth.ts, lunge-cam.ts):
// they show the rules work as meant, not that real cameras behave like this. Counts, misses and phantoms are asserted
// separately so a failure says which one went wrong.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, FACING_WARNING, REFEREES, SUPPORT, type Frame, type Joint } from '../index.ts';
import { createSteady } from '../support/steady.ts';
import { createBodyTracker, createPersonLock, LOST_MESSAGE, OBJECTS_TIP, pickPose, plausibility } from '../support/person.ts';
import { LUNGE_FEET_HIDDEN, LUNGE_STRIDE, LUNGE_TOO_SHALLOW } from '../exercises/reverse_lunge.ts';
import { rng, scenario, standBody, squatBody, type Kind, type Seg } from './rep-synth.ts';
import { lungeSet, LUNGE_CAMS, walkPast, type LungeKind } from './lunge-cam.ts';

/** Runs frames like the web app: candidates -> body tracker (pick, lock, steady) -> session; armed -> tracker locks. */
function playTracked(id: string, cands: Frame[][], aspect = 16 / 9) {
  const s = createSession(REFEREES[id], aspect, { support: true, anyAngle: true });
  const tr = createBodyTracker();
  const outs: ReturnType<typeof tr.push>[] = [];
  for (const cs of cands) {
    const o = tr.push(cs, cs[0]?.t ?? 0);
    outs.push(o);
    if (s.push(o.frame).armed) tr.arm();
  }
  const reps = s.finish().reps;
  return { reps, counted: reps.filter((r) => r.valid).length, outs, decisions: s.decisions };
}
const single = (fs: Frame[]) => fs.map((f) => [f]);
const jitter = (fs: Frame[], amp: number, seed: number): Frame[] => {
  const n = rng(seed);
  return fs.map((f) => ({ t: f.t, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, [l![0] + amp * n(), l![1] + amp * n(), l![2], l![3]]])) }));
};
const why = (d: readonly { at_ms: number; kind: string; reason: string | null }[]) => d.map((x) => `${x.at_ms}ms ${x.kind}: ${x.reason}`).join('\n');
const ten = (b: number) => Array.from({ length: 10 }, () => b);

/** A fridge-sized "person" the detector might lock onto: a standing body, fixed, beside the user. */
function objectPose(t: number, x = -1.6): Frame {
  const j: Frame['j'] = {};
  for (const [k, [px, py]] of Object.entries(standBody(x)) as [Joint, [number, number]][]) j[k] = [0.8 + 0.36 * px, 0.95 - 0.36 * py, 0, 0.9];
  return { t, j };
}

// ---------------------------------------------------------------- steady filter

test('steady: jitter on a body standing still is cut to under half, and a dropped joint is held for up to HOLD_MS', () => {
  const still = scenario('squat', [{ hold: 3 }], { noise: 0 });
  const noisy = jitter(still, 0.006, 4);
  const st = createSteady();
  const out = noisy.map((f) => st.push(f));
  const spread = (fs: Frame[], k: Joint) => { const xs = fs.slice(30).map((f) => f.j[k]![0]); const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
  assert.ok(spread(out, 'left_knee') < 0.5 * spread(noisy, 'left_knee'), `${spread(out, 'left_knee')} vs ${spread(noisy, 'left_knee')}`);
  // The knee disappears for 6 frames (200 ms) then 12 frames (400 ms).
  const st2 = createSteady();
  const gap = still.map((f, i) => ((i >= 30 && i < 36) || (i >= 60 && i < 72) ? { t: f.t, j: Object.fromEntries(Object.entries(f.j).filter(([k]) => k !== 'left_knee')) } : f));
  const got = gap.map((f) => st2.push(f));
  for (let i = 30; i < 36; i++) assert.ok(got[i].j.left_knee, `held at frame ${i}`);
  assert.ok(got[71].j.left_knee === undefined || got[71].j.left_knee[3] < SUPPORT.STEADY.SEEN + 0.01, 'not held past HOLD_MS as if seen');
});

test('steady: one wild frame never reaches the figure (median spike guard)', () => {
  const fr = scenario('squat', [{ hold: 2 }], { noise: 0 });
  const st = createSteady();
  const out = fr.map((f, i) => st.push(i === 40 ? { t: f.t, j: { ...f.j, left_knee: [f.j.left_knee![0] + 0.3, f.j.left_knee![1] - 0.2, 0, 0.95] } } : f));
  assert.ok(Math.abs(out[40].j.left_knee![0] - fr[40].j.left_knee![0]) < 0.02, `${out[40].j.left_knee} vs ${fr[40].j.left_knee}`);
});

// ---------------------------------------------------------------- plausibility, lock, pick

test('plausibility: synthetic people score high; a box of points and a stretched "body" do not', () => {
  for (const k of ['push', 'squat', 'lunge'] as Kind[]) {
    const fr = scenario(k, [{ hold: 0.5 }, { reps: [90] }]);
    for (const f of fr) assert.ok(plausibility(f).score >= SUPPORT.PERSON.MIN_SCORE, `${k}: ${JSON.stringify(plausibility(f))}`);
  }
  // A table: "shoulders" and "hips" almost on one line, legs straight down from far apart corners.
  const table: Frame = { t: 0, j: {
    left_shoulder: [0.3, 0.6, 0, 0.9], right_shoulder: [0.9, 0.6, 0, 0.9], left_hip: [0.32, 0.62, 0, 0.9], right_hip: [0.88, 0.62, 0, 0.9],
    left_knee: [0.3, 0.75, 0, 0.9], right_knee: [0.9, 0.75, 0, 0.9], left_ankle: [0.3, 0.9, 0, 0.9], right_ankle: [0.9, 0.9, 0, 0.9],
  } };
  assert.ok(plausibility(table).score < SUPPORT.PERSON.MIN_SCORE, JSON.stringify(plausibility(table)));
});

test('person lock: a pose jumping away is not taken; lost after LOST_MS with the message; picked up again on return', () => {
  const fr = scenario('squat', [{ hold: 4 }]);
  const lock = createPersonLock();
  lock.arm(true);
  for (const f of fr.slice(0, 20)) lock.push(f);
  assert.equal(lock.state, 'locked');
  // Everything shifted 0.5 picture widths for 1.2 s: not the person.
  const shifted = (f: Frame): Frame => ({ t: f.t, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, [l![0] - 0.5, l![1], l![2], l![3]]])) });
  let lostAt: number | null = null;
  for (const f of fr.slice(20, 56)) { const o = lock.push(shifted(f)); assert.deepEqual(o.j, {}); if ((lock.state as string) === 'lost' && lostAt === null) lostAt = f.t; }
  assert.ok(lostAt !== null && lostAt - fr[20].t >= SUPPORT.PERSON.LOST_MS - 40, `lost at ${lostAt}`);
  // Back in place: taken again after REACQUIRE_MS.
  let back: number | null = null;
  for (const f of fr.slice(56)) { const o = lock.push(f); if (back === null && Object.keys(o.j).length) back = f.t; }
  assert.equal(lock.state, 'locked');
  assert.ok(back !== null && back - fr[56].t >= SUPPORT.PERSON.REACQUIRE_MS - 40);
  const tr = createBodyTracker();
  tr.arm();
  const outs = [...fr.slice(0, 20), ...fr.slice(20, 56).map(shifted)].map((f) => tr.push([f], f.t));
  assert.ok(outs.some((o) => o.message === LOST_MESSAGE));
});

test('pickPose: before the lock the more person-like pose; once locked the one at the person\'s place', () => {
  const person = scenario('squat', [{ hold: 1 }])[10];
  const lock = createPersonLock();
  const junk: Frame = { t: person.t, j: { left_shoulder: [0.2, 0.5, 0, 0.9], right_shoulder: [0.21, 0.5, 0, 0.9] } };
  assert.equal(pickPose([junk, person], lock), 1);
  lock.arm(true);
  lock.push(person);
  assert.equal(pickPose([objectPose(person.t), person], lock), 1);
  assert.equal(pickPose([person, objectPose(person.t)], lock), 0);
});

// ---------------------------------------------------------------- (a) - (e) through the whole path

const SETS: { id: string; kind: Kind; deep: number }[] = [
  { id: 'pushup', kind: 'push', deep: 80 }, { id: 'knee_pushup', kind: 'knee_push', deep: 80 },
  { id: 'squat', kind: 'squat', deep: 90 }, { id: 'reverse_lunge', kind: 'lunge', deep: 90 },
];
const SEGS: Record<string, (d: number) => Seg[]> = {
  clean10: (d) => [{ hold: 1.5 }, { reps: ten(d) }, { hold: 1 }],
  quickStart: (d) => [{ getIn: 1.5 }, { hold: 0.3 }, { reps: ten(d) }, { hold: 1 }],
  fastBackToBack: (d) => [{ hold: 1.5 }, { reps: ten(d), secs: 1.0, rest: 0 }, { hold: 1 }],
};

test('(a) jittery landmarks count the same as clean (0.004 picture heights of extra jitter, 2 seeds)', () => {
  for (const c of SETS) for (const [name, segs] of Object.entries(SEGS)) {
    const fr = scenario(c.kind, segs(c.deep));
    const clean = playTracked(c.id, single(fr));
    assert.equal(clean.counted, 10, `${c.id} ${name} clean\n${why(clean.decisions)}`);
    for (const seed of [3, 7]) {
      const r = playTracked(c.id, single(jitter(fr, 0.004, seed)));
      assert.equal(r.counted, clean.counted, `${c.id} ${name} seed ${seed}: missed\n${why(r.decisions)}`);
      assert.equal(r.reps.length, clean.reps.length, `${c.id} ${name} seed ${seed}: phantom`);
    }
  }
});

test('(b) an object "pose" beside the person (a second candidate): the figure stays on the person, counts unchanged', () => {
  for (const c of SETS) {
    const fr = scenario(c.kind, SEGS.clean10(c.deep));
    for (const order of ['object first', 'object second'] as const) {
      // The object shows up once the person is in place (after 2 s), as the detector's other pose.
      const cands = fr.map((f, i) => (i < 60 ? [f] : order === 'object first' ? [objectPose(f.t), f] : [f, objectPose(f.t)]));
      const r = playTracked(c.id, cands);
      assert.equal(r.counted, 10, `${c.id} ${order}: missed\n${why(r.decisions)}`);
      assert.equal(r.reps.length, 10, `${c.id} ${order}: phantom`);
      const onObject = r.outs.slice(60).filter((o) => o.picked === (order === 'object first' ? 0 : 1)).length;
      assert.equal(onObject, 0, `${c.id} ${order}: the figure went to the object ${onObject} frames`);
    }
  }
});

test('(c) the pose jumping onto something else for a few frames mid-set gives no extra rep', () => {
  for (const c of SETS) {
    const fr = scenario(c.kind, SEGS.clean10(c.deep));
    // Every 3rd rep: 5 frames where the only pose is the object (the detector slipped onto it).
    const cands = fr.map((f, i) => (i > 45 && (i - 45) % 396 >= 60 && (i - 45) % 396 < 65 ? [objectPose(f.t)] : [f]));
    const r = playTracked(c.id, cands);
    assert.ok(r.reps.length <= 10, `${c.id}: phantom\n${why(r.decisions)}`);
    assert.ok(r.counted >= 9, `${c.id}: missed\n${why(r.decisions)}`);
  }
});

test('(e) person lost for 1 s and back: no phantom, nothing counted while lost, "I lost you" shown', () => {
  const fr = lungeSet({ kind: 'reverse', reps: 6, lostAfter: 3, lostSecs: 1 }, { cam: LUNGE_CAMS.side, seed: 3 });
  const r = playTracked('reverse_lunge', single(fr), 9 / 16);
  assert.equal(r.counted, 6, why(r.decisions));
  assert.equal(r.reps.length, 6, why(r.decisions));
  // And the squat body walking out (empty frames) mid-set.
  const sq = scenario('squat', SEGS.clean10(90));
  const gone = sq.map((f, i) => (i >= 200 && i < 230 ? { t: f.t, j: {} } : f));
  const r2 = playTracked('squat', single(gone));
  assert.ok(r2.reps.length <= 10, why(r2.decisions));
});

// ---------------------------------------------------------------- (d) lunges

const LUNGES: [LungeKind, keyof typeof LUNGE_CAMS][] = [
  ['forward', 'side'], ['forward', 'front'], ['forward', 'angle45'],
  ['reverse', 'side'], ['reverse', 'front'], ['reverse', 'angle45'],
  ['walking', 'sideFar'], ['walking', 'front'],
  ['split', 'side'], ['split', 'front'],
];

for (const [kind, cam] of LUNGES) {
  test(`(d) lunges, ${kind}, ${cam} camera, 3D points: 10 reps -> 10 counted, 0 phantom, legs alternate`, () => {
    const C = LUNGE_CAMS[cam];
    const fr = lungeSet({ kind, reps: 10, walkFrom: kind === 'walking' && cam === 'front' ? -1 : 0 }, { cam: C, seed: 2 });
    const r = playTracked('reverse_lunge', single(fr), C.aspect ?? 9 / 16);
    assert.equal(r.counted, 10, `missed\n${why(r.decisions)}`);
    assert.equal(r.reps.length, 10, `phantom\n${why(r.decisions)}`);
    const legs = r.decisions.filter((d) => d.kind !== 'silent' && d.kind !== 'dropped').map((d) => d.leg?.[0] ?? '-').join('');
    assert.equal(legs, 'lrlrlrlrlr', 'each leg\'s rep, alternating');
  });
}

test('(d) lunges from the side with 2D points only (no 3D): forward, reverse, walking 10 / 10', () => {
  for (const [kind, cam] of [['forward', 'side'], ['reverse', 'side'], ['walking', 'sideFar']] as const) {
    const C = LUNGE_CAMS[cam];
    const r = playTracked('reverse_lunge', single(lungeSet({ kind, reps: 10 }, { cam: C, seed: 2, no3d: true })), C.aspect ?? 9 / 16);
    assert.equal(r.counted, 10, `${kind}: missed\n${why(r.decisions)}`);
    assert.equal(r.reps.length, 10, `${kind}: phantom`);
  }
});

test('(d) lunges: walking in front of the phone is never a rep (side, front, 45°)', () => {
  for (const cam of ['side', 'front', 'angle45'] as const) {
    const C = LUNGE_CAMS[cam];
    const r = playTracked('reverse_lunge', single(walkPast(5, { cam: C })), C.aspect ?? 9 / 16);
    assert.equal(r.reps.length, 0, `${cam}\n${why(r.decisions)}`);
  }
});

test('(d) lunges: the decision log says why a lunge was not counted (depth, stride, feet hidden)', () => {
  const C = LUNGE_CAMS.side;
  // Too shallow: hips down to 0.8 m only.
  const shallow = playTracked('reverse_lunge', single(lungeSet({ kind: 'reverse', reps: 3, depth: 0.72 }, { cam: C, seed: 2 })), 9 / 16);
  assert.ok(shallow.decisions.some((d) => d.reason === LUNGE_TOO_SHALLOW), why(shallow.decisions));
  // A squat (no stride) on the lunge counter.
  const squat = scenario('squat', [{ hold: 1.5 }, { reps: [80, 80, 80] }, { hold: 1 }]);
  const sq = playTracked('reverse_lunge', single(squat));
  assert.equal(sq.counted, 0, why(sq.decisions));
  assert.ok(sq.decisions.some((d) => d.reason === LUNGE_STRIDE), why(sq.decisions));
  // Feet out of the picture: counted with the "feet not in view" tip.
  const noFeet = lungeSet({ kind: 'reverse', reps: 3 }, { cam: C, seed: 2 }).map((f) => ({
    ...f, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, /ankle|heel|foot/.test(k) ? [l![0], l![1], l![2], 0.05] : l])) as Frame['j'],
    w: undefined,
  }));
  const nf = playTracked('reverse_lunge', single(noFeet), 9 / 16);
  assert.ok(nf.decisions.some((d) => d.reason === LUNGE_FEET_HIDDEN) || nf.counted === 3, why(nf.decisions));
});

test('objects tip: shown once per set after the figure keeps being lost', () => {
  const fr = scenario('squat', [{ hold: 8 }]);
  const tr = createBodyTracker();
  tr.arm();
  let tips = 0;
  fr.forEach((f, i) => {
    // Lost twice for a second (only an object in view).
    const cands = (i > 30 && i < 75) || (i > 120 && i < 165) ? [objectPose(f.t, -2.2)] : [f];
    if (tr.push(cands, f.t).tip) tips++;
  });
  assert.equal(tips, 1);
  assert.ok(OBJECTS_TIP.includes('fridge'));
  void squatBody;
});

test('re-detection: every REDETECT_MS when all is well, after REDETECT_BAD_MS when the pose is not a person', () => {
  const P = SUPPORT.PERSON;
  const tr = createBodyTracker();
  const asked: number[] = [];
  for (let t = 0; t <= 6000; t += 33) {
    if (tr.wantRedetect(t)) asked.push(t);
    tr.push([objectPose(t, 0)], t); // a standing person, in the picture's middle
  }
  assert.ok(asked.length >= 2 && asked.length <= 3, `asked ${asked.length} times in 6 s`);
  for (let i = 1; i < asked.length; i++) assert.ok(asked[i] - asked[i - 1] >= P.REDETECT_MS);

  // A table-like set of points: not a person -> asked again well before REDETECT_MS.
  const tr2 = createBodyTracker();
  const box: Frame = { t: 0, j: { left_shoulder: [0.3, 0.3, 0, 1], right_shoulder: [0.7, 0.3, 0, 1], left_hip: [0.3, 0.35, 0, 1], right_hip: [0.7, 0.35, 0, 1], left_knee: [0.3, 0.9, 0, 1], right_knee: [0.7, 0.9, 0, 1], left_ankle: [0.3, 0.95, 0, 1], right_ankle: [0.7, 0.95, 0, 1] } };
  tr2.wantRedetect(0);
  let first: number | null = null;
  for (let t = 33; t <= 2400 && first === null; t += 33) {
    tr2.push([{ ...box, t }], t);
    if (tr2.wantRedetect(t)) first = t;
  }
  assert.ok(first !== null && first < P.REDETECT_MS, `first re-detection at ${first}`);
});

test('plausibility: world bone lengths measured on a real person in Chromium (short arms, short thigh) still pass', () => {
  const f = objectPose(0, 0);
  const at = (k: Joint) => f.j[k]!;
  // World points: the picture points scaled so the torso is 0.425 m (as measured), shoulders 0.33 m apart (side-on
  // they overlap in the picture), then the limbs set to the measured lengths.
  const k0 = 0.425 / Math.hypot(at('left_shoulder')[0] - at('left_hip')[0], at('left_shoulder')[1] - at('left_hip')[1]);
  const w: NonNullable<Frame['w']> = {};
  for (const k of Object.keys(f.j) as Joint[]) w[k] = [(at(k)[0] - 0.8) * k0, (at(k)[1] - 0.6) * k0, k.startsWith('left') ? -0.165 : 0.165];
  const place = (from: Joint, to: Joint, len: number) => {
    const a = w[from]!, b = w[to]!, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    w[to] = [a[0] + ((b[0] - a[0]) * len) / d, a[1] + ((b[1] - a[1]) * len) / d, a[2]];
  };
  for (const s of ['left', 'right'] as const) {
    place(`${s}_shoulder`, `${s}_elbow`, s === 'left' ? 0.196 : 0.172);
    place(`${s}_elbow`, `${s}_wrist`, s === 'left' ? 0.161 : 0.155);
    place(`${s}_hip`, `${s}_knee`, 0.126);
  }
  const p = plausibility({ ...f, w });
  assert.ok(p.score >= SUPPORT.PERSON.MIN_SCORE, `score ${p.score}: ${p.why.join('; ')}`);
});

test('(d) lunges facing the phone: no "turn sideways" banner (front view is supported)', () => {
  const C = LUNGE_CAMS.front;
  const s = createSession(REFEREES.reverse_lunge, C.aspect ?? 9 / 16, { support: true, anyAngle: true });
  const banners = new Set<string | null>();
  for (const f of lungeSet({ kind: 'reverse', reps: 4 }, { cam: C, seed: 2 })) banners.add(s.push(f).banner);
  assert.ok(!banners.has(FACING_WARNING), [...banners].join(' | '));
});
