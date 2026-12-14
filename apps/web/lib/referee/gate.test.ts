import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCountGate, GATE, gateCheck, gateParts, HOLD_REASON, NOBODY_REASON, setupTips } from './gate.ts';

const conf = (fill: number, set: Record<number, number> = {}) => Array.from({ length: 33 }, (_, i) => set[i] ?? fill);
const ARMS = ['shoulder', 'elbow', 'wrist'] as const;

test('gate: push-ups need the arms only (legs hidden facing the camera are fine)', () => {
  assert.deepEqual(gateParts({ kind: 'reps', primary: { name: 'elbow' } } as never), ['shoulder', 'elbow', 'wrist']);
  assert.deepEqual(gateParts({ kind: 'reps', primary: { name: 'knee' } } as never), ['hip', 'knee', 'ankle']);
  // Support checks: the exercise's own needed parts (loose trousers: a squat never waits for the knees).
  assert.deepEqual(gateParts({ kind: 'reps', primary: { name: 'knee' }, support: { needed: ['shoulder', 'hip'] } } as never), ['shoulder', 'hip']);
  assert.deepEqual(gateParts({ kind: 'hold', support: { needed: ['shoulder', 'elbow', 'hip'] } } as never), ['shoulder', 'elbow', 'hip']);
  const legsHidden = conf(0.9, { 23: 0.1, 24: 0.1, 25: 0.1, 26: 0.1, 27: 0.1, 28: 0.1 });
  assert.equal(gateCheck(legsHidden, ARMS).ok, true);
});

test('gate: one clear arm is enough (side-on, the far arm is hidden)', () => {
  assert.equal(gateCheck(conf(0.9, { 12: 0.2, 14: 0.2, 16: 0.2 }), ARMS).ok, true);
});

test('gate: names the missing part with a plain fix', () => {
  const g = gateCheck(conf(0.9, { 13: 0.2, 14: 0.3 }), ARMS);
  assert.deepEqual([g.ok, g.missing], [false, 'elbow']);
  const gate = createCountGate(ARMS);
  assert.equal(gate.push(conf(0.9, { 13: 0.2, 14: 0.3 }), 0).reason, 'Elbows not visible: lift the phone a little');
  assert.equal(gate.push(conf(0), 50).reason, NOBODY_REASON);
});

test('gate: ready after about a second clearly seen; a real break starts the second again', () => {
  const gate = createCountGate(ARMS);
  assert.deepEqual(gate.push(conf(0.9), 0), { ready: false, reason: HOLD_REASON });
  assert.equal(gate.push(conf(0.9), GATE.NEED_MS - 50).ready, false);
  const lost = conf(0.9, { 15: 0.1, 16: 0.1 });
  assert.equal(gate.push(lost, GATE.NEED_MS - 10).ready, false);
  assert.equal(gate.push(lost, GATE.NEED_MS + GATE.GRACE_MS).reason, 'Hands not visible: keep your hands in the picture');
  assert.equal(gate.push(conf(0.9), GATE.NEED_MS + 400).ready, false);
  assert.equal(gate.push(conf(0.9), 2 * GATE.NEED_MS + 420).ready, true);
});

test('gate: a wobble (short dip, or confidence just under 0.6) does not restart the countdown', () => {
  const gate = createCountGate(ARMS);
  gate.push(conf(0.9), 0);
  gate.push(conf(0.9), 400);
  assert.equal(gate.push(conf(0.9, { 15: 0.2, 16: 0.2 }), 500).ready, false); // dip shorter than GRACE_MS
  assert.equal(gate.push(conf(0.55), 700).ready, false); // under MIN_CONF but above KEEP_CONF: still held
  assert.equal(gate.push(conf(0.55), GATE.NEED_MS + 10).ready, true);
  // but 0.55 is not enough to start from nothing
  const fresh = createCountGate(ARMS);
  assert.notEqual(fresh.push(conf(0.55), 0).reason, HOLD_REASON);
});

test('tips: unmet checks become short amber tips; side-on is not pushed when the front view is judged', () => {
  const checks = [
    { id: 'side', label: '', ok: false, fix: '' }, { id: 'steady', label: '', ok: false, fix: '' },
    { id: 'light', label: '', ok: true, fix: null },
  ] as never;
  assert.deepEqual(setupTips(checks, { portrait: true, landscapeBest: true, frontOk: false }).map((t) => t.id), ['landscape', 'side', 'steady']);
  assert.deepEqual(setupTips(checks, { portrait: false, landscapeBest: true, frontOk: true }).map((t) => t.id), ['steady']);
});
