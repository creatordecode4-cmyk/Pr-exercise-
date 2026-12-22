// Explaining the count + getting in position before the clock (pure logic only; the screens use these).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  INTEGRITY_REASONS, NO_PAUSE, PAUSE_MAX_GAP_MS, POSE_LOST_MS, POSITION_HOLD_MS, POSITION_LOST_MS, START_ANYWAY_MS, TOO_FAST, WHY_TIP,
  canStartAnyway, dropout, hasPose, legsInView, poseLost, sideOnSeen, startPositionGate, stepPauseClock, stepPositionGate, whyBreakdown, whyKind,
  type Frame, type PositionGate, type SetupCheck,
} from '../index.ts';
import { holdTop } from './pushup-synth.ts';
import { KNEE_PUSHUP_REASON, LEGS_UNSEEN } from '../exercises/pushup.ts';

const check = (id: SetupCheck['id'], ok: boolean): SetupCheck => ({ id, label: id, ok, fix: ok ? null : 'fix', short: ok ? null : 'fix' });
/** Steps every 100 ms from `from` to `to` with one side-on reading. */
const hold = (g: PositionGate, from: number, to: number, side: boolean | null, o = {}) => {
  for (let t = from; t <= to; t += 100) g = stepPositionGate(g, t, side, o);
  return g;
};

test('"Legs in view" chip comes from the setup check "body"', () => {
  assert.equal(legsInView(null), null);
  assert.equal(legsInView([check('side', true), check('body', false)]), false);
  assert.equal(legsInView([check('body', true)]), true);
});

test('side-on reading: true side-on, false facing, null when a shoulder or hip is missing (never side-on)', () => {
  const side = holdTop(0.5), front = holdTop(0.5, { turned: () => true });
  const without = (fr: Frame[], k: 'right_shoulder' | 'right_hip') => fr.map((f) => { const j = { ...f.j }; delete j[k]; return { t: f.t, j }; });
  assert.equal(sideOnSeen(side), true);
  assert.equal(sideOnSeen(front), false);
  for (const k of ['right_shoulder', 'right_hip'] as const) {
    assert.equal(sideOnSeen(without(front, k)), null);
    assert.equal(sideOnSeen(without(side, k)), null, 'the referee would not count either');
  }
  assert.equal(sideOnSeen([]), null);
  assert.equal(sideOnSeen(side.slice(0, 2)), null, 'too few frames');
  for (let seed = 1; seed <= 10; seed++) {
    assert.notEqual(sideOnSeen(dropout(front, 0.2, seed)), true, `facing + dropout, seed ${seed}`);
  }
});

test('position gate: side-on ~1 s, then 3-2-1, then the clock; not before', () => {
  let g = hold(startPositionGate(0), 0, 1900, false);
  g = hold(g, 2000, 2900, true);
  assert.equal(g.countFrom, null, 'held for less than POSITION_HOLD_MS');
  g = hold(g, 3000, 3000, true);
  assert.equal(g.countFrom, 2000 + POSITION_HOLD_MS);
  g = hold(g, 3100, 5900, true);
  assert.equal(g.done, null, 'the 3-2-1 is still running');
  assert.equal(hold(g, 6000, 6000, true).done, 'side_on');
});

test('position gate: turning away cancels the 3-2-1; a short blink does not, but never starts the clock itself', () => {
  const counting = hold(startPositionGate(0), 0, 2000, true);
  assert.equal(counting.countFrom, 1000);
  const blink = hold(hold(counting, 2100, 2400, null), 2500, 4000, true);
  assert.equal(blink.done, 'side_on', 'blink shorter than POSITION_LOST_MS');
  for (const away of [false, null]) {
    const g = hold(counting, 2100, 2100 + POSITION_LOST_MS, away);
    assert.equal(g.countFrom, null);
    assert.equal(hold(g, 2700, 3600, true).countFrom, null, 'a new full hold is needed');
  }
  assert.equal(hold(hold(counting, 2100, 3900, true), 4000, 4000, false).done, null, 'lost on the very last step');
});

test('position gate: never starts by itself without side-on; "Start anyway" works only after 20 s, with the 3-2-1', () => {
  const front = hold(startPositionGate(0), 0, 120_000, false);
  assert.equal(front.countFrom, null);
  assert.equal(front.done, null);
  const early = hold(startPositionGate(0), 0, START_ANYWAY_MS - 100, false);
  assert.equal(canStartAnyway(early, START_ANYWAY_MS - 1), false);
  assert.equal(stepPositionGate(early, START_ANYWAY_MS - 1, false, { anyway: true }).forced, false, 'too early: ignored');
  assert.equal(canStartAnyway(early, START_ANYWAY_MS), true);
  let g = stepPositionGate(early, START_ANYWAY_MS, false, { anyway: true });
  assert.equal(canStartAnyway(g, START_ANYWAY_MS + 100), false, 'hidden while counting');
  g = hold(g, START_ANYWAY_MS + 100, START_ANYWAY_MS + 2900, false);
  assert.equal(g.done, null);
  assert.equal(hold(g, START_ANYWAY_MS + 3000, START_ANYWAY_MS + 3000, false).done, 'anyway');
});

test('position gate: countdownMs 0 (live battle: the server counts down) is done right after the hold', () => {
  const o = { countdownMs: 0 };
  assert.equal(hold(startPositionGate(0), 0, 900, true, o).done, null);
  assert.equal(hold(startPositionGate(0), 0, 1000, true, o).done, 'side_on');
});

test('pose lost after 500 ms without a drawable pose', () => {
  assert.equal(poseLost(1000, 1000 + POSE_LOST_MS - 1), false);
  assert.equal(poseLost(1000, 1000 + POSE_LOST_MS), true);
  assert.equal(hasPose({ t: 0, j: {} }), false);
  assert.equal(hasPose({ t: 0, j: { nose: [0.5, 0.5, 0, 0.1] } }), false);
  assert.equal(hasPose({ t: 0, j: { nose: [0.5, 0.5, 0, 0.9] } }), true);
});

test('paused-time counter: adds frame gaps only while paused, skips long gaps', () => {
  let c = NO_PAUSE;
  for (let t = 0; t <= 1000; t += 100) c = stepPauseClock(c, t, false);
  assert.equal(c.ms, 0);
  for (let t = 1100; t <= 4100; t += 100) c = stepPauseClock(c, t, true); // paused 1100..4100: 3000 ms
  assert.equal(c.ms, 3000);
  c = stepPauseClock(c, 4100 + PAUSE_MAX_GAP_MS + 1, true); // a stall (app in the background) is not counted
  assert.equal(c.ms, 3000);
  c = stepPauseClock(c, 4100 + PAUSE_MAX_GAP_MS + 101, false);
  assert.equal(c.ms, 3000, 'the frame that resumes does not add');
});

test('reasons are grouped from the referee\'s own words', () => {
  assert.equal(whyKind(KNEE_PUSHUP_REASON), 'knees');
  assert.equal(whyKind('Not deep enough: lower your chest until your elbows reach 90°'), 'shallow');
  assert.equal(whyKind('Hips sagging: squeeze your glutes to keep one straight line'), 'body');
  assert.equal(whyKind('Body not straight: keep one line from shoulders to knees'), 'body');
  assert.equal(whyKind('Hips too high: lower them into one straight line'), 'body');
  assert.equal(whyKind(LEGS_UNSEEN), 'legs_unseen');
  assert.equal(whyKind(TOO_FAST), 'too_fast');
  assert.equal(whyKind(INTEGRITY_REASONS.out_of_frame), 'camera');
  assert.equal(whyKind('something new'), 'other');
});

test('breakdown: nothing to explain when every rep counted and paused 3 s or less', () => {
  assert.equal(whyBreakdown([{ valid: true, reason: null }], 3000), null);
  assert.equal(whyBreakdown([], 0), null);
});

test('breakdown: the phone case (8 s facing, knees, 0 counted) reads plainly', () => {
  const why = whyBreakdown([
    { valid: false, reason: KNEE_PUSHUP_REASON }, { valid: false, reason: KNEE_PUSHUP_REASON },
    { valid: false, reason: 'Not deep enough: lower your chest until your elbows reach 90°' },
    { valid: false, reason: 'Hips sagging: squeeze your glutes to keep one straight line' },
    { valid: true, reason: LEGS_UNSEEN },
  ], 8400)!;
  assert.equal(why.title, 'Why only 1 counted');
  assert.deepEqual(why.lines.map((l) => l.text), [
    '8 s facing the camera: reps are not counted then',
    "2 knee push-ups: keep your legs straight",
    '1 rep too shallow: go lower',
    '1 rep with the body not straight',
    '1 rep counted as approximate: legs not in view',
  ]);
  assert.equal(why.tip, WHY_TIP);
  assert.equal(WHY_TIP, 'Phone on the floor, about 2 m away, you side-on');
});

test('breakdown: only paused time (all reps counted) still explains', () => {
  const why = whyBreakdown([{ valid: true, reason: null }, { valid: true, reason: null }], 5200)!;
  assert.equal(why.title, 'Why only 2 counted');
  assert.deepEqual(why.lines.map((l) => l.kind), ['facing']);
  assert.equal(why.lines[0].n, 5);
});
