// Pre-start: the gentler phone thresholds (MATCH_SETUP), feet optional for push-up / plank, the short fix lines,
// and the practice-vs-required start rules. The default SETUP (web page) must stay exactly as strict as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  checkSetup, setupPassed, MATCH_SETUP, SETUP, feetOptional, parseRecording, pushup, squat, plank, EXERCISES,
  type Frame, type Joint, type Landmark,
} from '../index.ts';
import {
  prestartMode, startButton, autoCountdownDue, countdownLeft, setupCard, botLeadText, COUNTDOWN_MS,
} from '../../prestart.ts';
import { pickBotName, rememberBotName, BOT_NAMES } from '../../bot.ts';
import { ASPECT, place } from './place.ts';

const dir = new URL('./fixtures/', import.meta.url);
const load = (name: string) => parseRecording(readFileSync(new URL(`${name}.json`, dir), 'utf8')).frames;
const mapJoints = (f: Frame, fn: (l: Landmark, k: Joint) => Landmark): Frame =>
  ({ t: f.t, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, fn(l, k as Joint)])) });
const byId = (c: ReturnType<typeof checkSetup>, id: string) => c.find((x) => x.id === id)!;

const standing = place(load('squat_clean')).slice(0, 20); // 1 s standing still, side-on, 50 ms frames
const pushupFrames = place(load('pushup_clean')).slice(0, 20);
const plankFrames = place(load('plank_hold')).slice(0, 20);
/** Feet below the picture (cut off) and barely seen; everything else as filmed. */
const feetCut = (fs: Frame[]) => fs.map((f) => mapJoints(f, (l, k) => (/ankle|heel|foot/.test(k) ? [l[0], 1.3, l[2], 0.1] : l)));

test('the web page default is unchanged: SETUP thresholds and a 1 s window', () => {
  assert.equal(SETUP.WINDOW_MS, 1000);
  assert.equal(SETUP.LIGHT_CONFIDENCE, 0.8);
  assert.equal(SETUP.PHONE_MOTION, 0.25);
  assert.equal(SETUP.STILL_DRIFT, 0.03);
  assert.ok(setupPassed(checkSetup(squat, standing, { aspect: ASPECT, phoneMotion: 0.05 })));
});

test('match tuning: a check only has to hold about 0.5 s', () => {
  assert.equal(MATCH_SETUP.WINDOW_MS, 500);
  const half = standing.slice(0, 10); // 450 ms of camera
  assert.equal(setupPassed(checkSetup(squat, half, { aspect: ASPECT, phoneMotion: 0.05 })), false, 'default still waits for 1 s');
  assert.ok(setupPassed(checkSetup(squat, half, { aspect: ASPECT, phoneMotion: 0.05, tuning: MATCH_SETUP })));
});

test('match tuning: looser light and phone-steady thresholds, but not unlimited', () => {
  const dimmish = standing.map((f) => mapJoints(f, (l) => [l[0], l[1], l[2], 0.77]));
  assert.equal(byId(checkSetup(squat, dimmish, { aspect: ASPECT, phoneMotion: 0 }), 'light').ok, false);
  assert.equal(byId(checkSetup(squat, dimmish, { aspect: ASPECT, phoneMotion: 0, tuning: MATCH_SETUP }), 'light').ok, true);
  const dark = standing.map((f) => mapJoints(f, (l) => [l[0], l[1], l[2], 0.6]));
  assert.equal(byId(checkSetup(squat, dark, { aspect: ASPECT, phoneMotion: 0, tuning: MATCH_SETUP }), 'light').ok, false);

  const steady = (m: number, tuning?: typeof MATCH_SETUP) => byId(checkSetup(squat, standing, { aspect: ASPECT, phoneMotion: m, tuning }), 'steady').ok;
  assert.equal(steady(0.3), false);
  assert.equal(steady(0.3, MATCH_SETUP), true);
  assert.equal(steady(0.6, MATCH_SETUP), false, 'a phone that is clearly moving still fails');
});

test('feet optional: only push-ups (all variants) and plank', () => {
  for (const id of ['pushup', 'diamond_pushup', 'plank']) assert.ok(feetOptional(EXERCISES[id]), id);
  for (const id of ['squat', 'pullup', 'reverse_lunge']) assert.equal(feetOptional(EXERCISES[id]), false, id);
});

test('push-up / plank: feet cut off pass when shoulder, hip and knee are seen (match tuning only)', () => {
  for (const [ex, frames] of [[pushup, pushupFrames], [plank, plankFrames]] as const) {
    const opts = { aspect: ASPECT, phoneMotion: 0 };
    assert.ok(setupPassed(checkSetup(ex, frames, { ...opts, tuning: MATCH_SETUP })), `${ex.id} whole body`);
    const cut = feetCut(frames);
    assert.equal(byId(checkSetup(ex, cut, opts), 'body').ok, false, `${ex.id}: default still wants the feet`);
    const m = checkSetup(ex, cut, { ...opts, tuning: MATCH_SETUP });
    assert.ok(setupPassed(m), `${ex.id}: ${JSON.stringify(m.filter((c) => !c.ok))}`);
  }
});

test('push-up: feet AND knees cut off still fail (the knee has to be seen)', () => {
  const cut = pushupFrames.map((f) => mapJoints(f, (l, k) => (/ankle|knee/.test(k) ? [l[0], 1.3, l[2], 0.1] : l)));
  const body = byId(checkSetup(pushup, cut, { aspect: ASPECT, phoneMotion: 0, tuning: MATCH_SETUP }), 'body');
  assert.equal(body.ok, false);
  assert.match(body.fix!, /feet|knee/);
});

test('squat: feet cut off still fail with match tuning', () => {
  const body = byId(checkSetup(squat, feetCut(standing), { aspect: ASPECT, phoneMotion: 0, tuning: MATCH_SETUP }), 'body');
  assert.equal(body.ok, false);
});

test('every failed check has a short one-line fix (<= 40 chars); passed checks have none', () => {
  const bad = feetCut(standing).map((f) => mapJoints(f, (l) => [l[0], l[1], l[2], Math.min(l[3], 0.5)]));
  const all = [...checkSetup(squat, bad, { aspect: ASPECT, phoneMotion: 1 }), ...checkSetup(squat, bad.slice(0, 2), { aspect: ASPECT, phoneMotion: 1 })];
  const failed = all.filter((c) => !c.ok);
  assert.ok(failed.length >= 9, `${failed.length} failed`);
  for (const c of failed) assert.ok(c.short && c.short.length <= 40, `${c.id}: "${c.short}"`);
  for (const c of checkSetup(squat, standing, { aspect: ASPECT, phoneMotion: 0 })) assert.equal(c.short, null);
});

// ---------- start rules ----------

test('practice vs BOT = advice; any battle (ranked or friend) or solo set = required', () => {
  assert.equal(prestartMode({ bot: { name: 'x' }, battle: null }), 'advice');
  assert.equal(prestartMode({ bot: null, battle: { id: 'b' } }), 'required');
  assert.equal(prestartMode({ bot: { name: 'x' }, battle: { id: 'b' } }), 'required');
  assert.equal(prestartMode({ bot: null, battle: null }), 'required');
});

test('Start button: always on in practice ("Start anyway"); required checks block it', () => {
  assert.deepEqual(startButton('advice', false, false), { enabled: true, label: 'Start anyway' });
  assert.deepEqual(startButton('advice', true, false), { enabled: true, label: 'Start' });
  assert.deepEqual(startButton('required', false, false), { enabled: false, label: 'Fix the checks to start' });
  assert.deepEqual(startButton('required', true, false), { enabled: true, label: 'Start' });
  assert.equal(startButton('advice', true, true).enabled, false, 'no double start');
});

test('auto countdown: practice only, all checks passing, once per screen', () => {
  const base = { mode: 'advice' as const, ready: true, autoUsed: false, counting: false };
  assert.equal(autoCountdownDue(base), true);
  assert.equal(autoCountdownDue({ ...base, mode: 'required' }), false);
  assert.equal(autoCountdownDue({ ...base, ready: false }), false);
  assert.equal(autoCountdownDue({ ...base, autoUsed: true }), false, 'after a Cancel the player starts it');
  assert.equal(autoCountdownDue({ ...base, counting: true }), false);
});

test('countdown: 3 s -> 3, 2, 1, 0', () => {
  assert.equal(COUNTDOWN_MS, 3000);
  assert.deepEqual([0, 1, 999, 1000, 2001, 2999, 3000, 9000].map((d) => countdownLeft(100, 100 + d)), [3, 3, 3, 2, 1, 1, 0, 0]);
});

test('checklist card: only failed checks, most important first, at most 3 lines', () => {
  assert.deepEqual(setupCard(null), { state: 'waiting', lines: [], more: 0 });
  assert.deepEqual(setupCard(checkSetup(squat, standing, { aspect: ASPECT, phoneMotion: 0 })), { state: 'ok', lines: [], more: 0 });
  const bad = feetCut(standing).map((f) => mapJoints(f, (l) => [l[0], l[1], l[2], Math.min(l[3], 0.5)]));
  const checks = checkSetup(squat, bad, { aspect: ASPECT, phoneMotion: 1 });
  const card = setupCard(checks);
  const failed = checks.filter((c) => !c.ok).length;
  assert.equal(card.state, 'fix');
  assert.equal(card.lines.length, Math.min(3, failed));
  assert.equal(card.more, failed - card.lines.length);
  assert.equal(card.lines[0].id, 'body');
  assert.ok(card.lines.every((l) => l.text.length <= 40 && l.full.length >= l.text.length));
});

// ---------- BOT name ----------

test('in-match lead line never repeats the bot name', () => {
  for (const [y, b] of [[1, 0], [0, 1], [2, 2]]) {
    const t = botLeadText(y, b);
    assert.ok(!BOT_NAMES.some((n) => t.includes(n)), t);
  }
  assert.equal(botLeadText(0, 3), 'BOT leads');
});

test('the BOT name is never the same twice in a row', () => {
  let recent: string[] = [];
  let last = '';
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i++) {
    const n = pickBotName(recent, rng);
    assert.notEqual(n, last, `match ${i}`);
    recent = rememberBotName(recent, n);
    last = n;
  }
});
