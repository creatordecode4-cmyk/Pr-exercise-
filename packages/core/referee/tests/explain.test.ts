// Explaining the count + getting in position before the clock (pure logic only; the screens use these).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  INTEGRITY_REASONS, NO_PAUSE, PAUSE_MAX_GAP_MS, POSITION_HOLD_MS, POSITION_MAX_MS, TOO_FAST, WHY_TIP, positionChips,
  positionSecondsLeft, startPositionGate, stepPauseClock, stepPositionGate, whyBreakdown, whyKind, type PositionChips, type SetupCheck,
} from '../index.ts';
import { KNEE_PUSHUP_REASON, LEGS_UNSEEN } from '../exercises/pushup.ts';

const GREEN: PositionChips = { sideOn: true, legsInView: true };
const check = (id: SetupCheck['id'], ok: boolean): SetupCheck => ({ id, label: id, ok, fix: ok ? null : 'fix', short: ok ? null : 'fix' });

test('chips come from the existing setup checks: side -> "Side-on", body -> "Legs in view"', () => {
  assert.deepEqual(positionChips(null), { sideOn: null, legsInView: null });
  assert.deepEqual(positionChips([check('side', true), check('body', false), check('light', false)]), { sideOn: true, legsInView: false });
});

test('position gate: both chips green for ~1 s starts the clock, not before', () => {
  let g = startPositionGate(0);
  g = stepPositionGate(g, 2000, GREEN);
  assert.equal(g.done, null);
  g = stepPositionGate(g, 2000 + POSITION_HOLD_MS - 1, GREEN);
  assert.equal(g.done, null, 'green for less than the hold time');
  g = stepPositionGate(g, 2000 + POSITION_HOLD_MS, GREEN);
  assert.equal(g.done, 'ready');
});

test('position gate: a red chip resets the hold', () => {
  let g = startPositionGate(0);
  g = stepPositionGate(g, 1000, GREEN);
  g = stepPositionGate(g, 1800, { sideOn: false, legsInView: true }); // turned to face the camera
  g = stepPositionGate(g, 2100, GREEN);
  g = stepPositionGate(g, 2100 + POSITION_HOLD_MS - 100, GREEN);
  assert.equal(g.done, null);
  g = stepPositionGate(g, 2100 + POSITION_HOLD_MS, GREEN);
  assert.equal(g.done, 'ready');
  assert.equal(stepPositionGate(startPositionGate(0), 5000, { sideOn: true, legsInView: null }).done, null, 'no reading is not green');
});

test('position gate: "I\'m ready" starts at once; after 15 s it starts anyway; the reason never changes', () => {
  const tapped = stepPositionGate(startPositionGate(0), 300, { sideOn: false, legsInView: false }, true);
  assert.equal(tapped.done, 'tapped');
  assert.equal(stepPositionGate(tapped, 400, GREEN).done, 'tapped');
  let g = startPositionGate(1000);
  g = stepPositionGate(g, 1000 + POSITION_MAX_MS - 1, { sideOn: false, legsInView: true });
  assert.equal(g.done, null);
  assert.equal(positionSecondsLeft(g, 1000 + POSITION_MAX_MS - 1), 1);
  g = stepPositionGate(g, 1000 + POSITION_MAX_MS, { sideOn: false, legsInView: true });
  assert.equal(g.done, 'timeout');
  assert.equal(positionSecondsLeft(startPositionGate(0), 0), 15);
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
