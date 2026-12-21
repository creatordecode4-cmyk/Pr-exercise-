// Push-up cases from real user feedback (Dec 2026): clean, floor-hugging reps were rejected. SYNTHETIC landmark
// sequences (fixtures/generate.ts) shaped like what a phone on the floor sees. See exercises/pushup.ts for the causes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRepCounter, createSession, judgeSet, MIN_REP_MS, pushup, TOO_FAST, type Frame, type Joint } from '../index.ts';
import { pushupSet, type PushupRep } from './fixtures/generate.ts';
import { ASPECT, place } from './place.ts';

const NOT_DEEP = pushup.faults[0].message;
const SAG = pushup.faults[1].message;
const verdicts = (frames: Frame[]) => judgeSet(pushup, frames).map((r) => (r.valid ? 'V' : r.reason));
const reps = (n: number, r: PushupRep) => Array.from({ length: n }, () => r);

/** Lowers the detector confidence of some joints on frames where `when` holds (a joint hidden behind the body). */
const hide = (frames: Frame[], joints: Joint[], when: (f: Frame) => boolean, vis = 0.2): Frame[] =>
  frames.map((f) => {
    if (!when(f)) return f;
    const j = { ...f.j };
    for (const k of joints) if (j[k]) j[k] = [j[k]![0], j[k]![1], j[k]![2], vis];
    return { ...f, j };
  });
/** Shoulder close to the floor: the vertical gap shoulder-to-wrist is under `gap` (body units, arm ~0.57). */
const low = (gap: number) => (f: Frame) => f.j.left_wrist![1] - f.j.left_shoulder![1] < gap;
const ELBOWS: Joint[] = ['left_elbow', 'right_elbow'];

test('good reps: full depth and lockout count', () => {
  assert.deepEqual(verdicts(pushupSet(reps(5, { bottom: 80 }), 21)), ['V', 'V', 'V', 'V', 'V']);
});

test('a real-life lockout (arms read about 152-156° in 2D) counts: it used to fail "arms not straight"', () => {
  assert.deepEqual(verdicts(pushupSet(reps(5, { bottom: 80, top: 154 }), 22)), ['V', 'V', 'V', 'V', 'V']);
});

test('floor-hugging reps with the elbows hidden at the bottom count (elbow worked out from shoulder and wrist)', () => {
  const frames = hide(pushupSet(reps(5, { bottom: 55 }), 23), ELBOWS, low(0.5));
  assert.ok(frames.some(low(0.5)), 'the test really hides the elbows');
  const out = judgeSet(pushup, frames);
  assert.deepEqual(out.map((r) => r.valid), [true, true, true, true, true]);
  for (const r of out) assert.ok(r.angles.elbow_min < 75, `depth seen through the dropout: ${r.angles.elbow_min}`);
});

test('elbows AND wrists hidden at the bottom: the last seen wrist is used, reps still count', () => {
  const frames = hide(pushupSet(reps(4, { bottom: 60 }), 24), [...ELBOWS, 'left_wrist', 'right_wrist'], low(0.45));
  assert.deepEqual(verdicts(frames), ['V', 'V', 'V', 'V']);
});

test('the clearer arm is used: near arm hidden, far arm seen', () => {
  const frames = hide(pushupSet(reps(3, { bottom: 80 }), 25), ['left_elbow', 'left_wrist'], () => true, 0.3);
  assert.deepEqual(verdicts(frames), ['V', 'V', 'V']);
});

test('shallow reps do not count and say "not deep enough"', () => {
  assert.deepEqual(verdicts(pushupSet(reps(3, { bottom: 118 }), 26)), [NOT_DEEP, NOT_DEEP, NOT_DEEP]);
});

test('sagging hips do not count and say so', () => {
  assert.deepEqual(verdicts(pushupSet(reps(3, { bottom: 80, sag: 0.16 }), 27)), [SAG, SAG, SAG]);
});

test('a short dropout of the whole body mid-rep (0.2 s) does not lose the rep', () => {
  const frames = pushupSet(reps(3, { bottom: 80 }), 28);
  // Each rep: 1 s at the top (20 frames), then 32 frames down-and-up and 8 at the top. Blank 4 frames (0.2 s)
  // near the bottom of every rep, where losing the deepest angle would fail the depth check.
  const blanked = frames.map((f, i) => (i >= 20 && i < 140 && (i - 20) % 40 >= 13 && (i - 20) % 40 < 17 ? { t: f.t, j: {} } : f));
  assert.equal(blanked.filter((f) => !f.j.left_shoulder).length, 12);
  assert.deepEqual(verdicts(blanked), ['V', 'V', 'V']);
});

test('reps faster than the server allows (0.8 s) do not count and say "too fast"', () => {
  const out = judgeSet(pushup, pushupSet(reps(4, { bottom: 80, seconds: 0.3 }), 29));
  assert.equal(out.length, 4);
  // The first rep too: it has no rep before it, but its own down-and-up is shorter than any human rep (a bounce).
  for (const r of out) assert.equal(r.reason, TOO_FAST);
  assert.equal(MIN_REP_MS, 800);
});

test('a slow, honest pace is never "too fast"', () => {
  assert.ok(judgeSet(pushup, pushupSet(reps(4, { bottom: 80, seconds: 1.2 }), 30)).every((r) => r.valid));
});

test('jitter at the top or at the bottom threshold never counts a rep', () => {
  const still = pushupSet([], 31, 0.012, 6); // 6 s at the top, 3x normal noise
  assert.equal(judgeSet(pushup, still).length, 0);
});

test('every rejected rep in a live session has a plain reason, including body out of frame', () => {
  const frames = place(pushupSet([{ bottom: 80 }, { bottom: 120 }, { bottom: 80, sag: 0.16 }, { bottom: 80 }], 32));
  // the last rep: the hips leave the frame for 0.6 s (feet out of frame only make a rep approximate: pushup-form.test.ts)
  const cut = frames.map((f, i) => (i > frames.length - 50 && i < frames.length - 38
    ? { ...f, j: { ...f.j, left_hip: [f.j.left_hip![0], 1.2, 0, 0.9], right_hip: [f.j.right_hip![0], 1.2, 0, 0.6] } } as Frame : f));
  const s = createSession(pushup, ASPECT);
  cut.forEach((f) => s.push(f));
  const out = s.finish().reps;
  assert.deepEqual(out.map((r) => r.valid), [true, false, false, false]);
  for (const r of out.filter((x) => !x.valid)) assert.ok(r.reason && r.reason.includes(':'), `plain "what: fix" reason: ${r.reason}`);
  assert.match(out[3].reason!, /Body out of frame/);
});

test('the counter exposes its live angle and whether it was inferred (debug view)', () => {
  const c = createRepCounter(pushup);
  const frames = hide(pushupSet([{ bottom: 55 }], 33), ELBOWS, low(0.5));
  let sawInferred = false;
  for (const f of frames) { c.push(f); if (c.inferred) sawInferred = true; }
  assert.ok(sawInferred);
  assert.ok(c.angle !== null && c.angle > 140, `ends at the top: ${c.angle}`);
});
