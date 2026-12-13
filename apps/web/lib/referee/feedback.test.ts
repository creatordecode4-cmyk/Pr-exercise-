import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addManual, addPending, countdownLeft, repLine, createVoiceGate, listManual, listPending, loadAudioPrefs, MANUAL_KEEP, removePending, repCue,
  saveAudioPrefs, shortCue, type KV,
} from './feedback.ts';

const mem = (init: Record<string, string> = {}): KV => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

test('voice gate: at most one cue every 3 s, the same cue waits 8 s, dropped cues are not queued', () => {
  const ok = createVoiceGate();
  assert.equal(ok('Good rep', 0), true);
  assert.equal(ok('Go lower', 1000), false, 'too soon');
  assert.equal(ok('Go lower', 2999), false);
  assert.equal(ok('Go lower', 3000), true);
  assert.equal(ok('Go lower', 6500), false, 'same sentence needs 8 s');
  assert.equal(ok('Hips sagging', 6500), true, 'a different one only needs 3 s');
  assert.equal(ok('Hips sagging', 14600), true);
});

test('short cues and rep cues', () => {
  assert.equal(shortCue('Hips sagging: squeeze your glutes to keep one straight line'), 'Hips sagging');
  assert.equal(shortCue('Good form'), 'Good form');
  assert.equal(repCue({ rep_no: 1, valid: true, reason: null, form_score: 1, angles: {} }), 'Good rep');
  assert.equal(repCue({ rep_no: 2, valid: true, reason: 'Go lower: bend your elbows to 90°', form_score: 0.8, angles: {} }), 'Good rep');
  assert.equal(repCue({ rep_no: 3, valid: false, reason: 'Go lower: bend your elbows to 90°', form_score: 0.5, angles: {} }), 'Go lower');
  assert.equal(repCue({ rep_no: 4, valid: false, reason: null, form_score: 0, angles: {} }), 'Not counted');
});

test('audio prefs: default on, remembered, junk ignored', () => {
  const kv = mem();
  assert.deepEqual(loadAudioPrefs(kv), { sound: true, voice: true });
  saveAudioPrefs(kv, { sound: false, voice: true });
  assert.deepEqual(loadAudioPrefs(kv), { sound: false, voice: true });
  assert.deepEqual(loadAudioPrefs(mem({ 'pr.web.audio.v1': '{oops' })), { sound: true, voice: true });
  assert.deepEqual(loadAudioPrefs(mem({ 'pr.web.audio.v1': '{"sound":"no"}' })), { sound: true, voice: true });
});

test('pending sets: added once per session, removed after the server confirms, corrupt storage = empty', () => {
  const kv = mem();
  const set = { sessionId: 's1', exerciseId: 'pushup', exerciseName: 'Push-up', reps: [], flags: { out_of_frame: 0, low_confidence: 0, pose_jump: 0, identical_timing: false } };
  addPending(kv, set);
  addPending(kv, set);
  assert.equal(listPending(kv).length, 1);
  addPending(kv, { ...set, sessionId: 's2' });
  removePending(kv, 's1');
  assert.deepEqual(listPending(kv).map((p) => p.sessionId), ['s2']);
  assert.deepEqual(listPending(mem({ 'pr.web.pendingSets.v1': 'not json' })), []);
  assert.deepEqual(listPending(mem({ 'pr.web.pendingSets.v1': '{"a":1}' })), []);
});

test('manual sets: newest first, filtered by exercise, capped', () => {
  const kv = mem();
  addManual(kv, { exerciseId: 'bench_dips', amount: 10, unit: 'reps', at: '2026-12-13T10:00:00Z' });
  addManual(kv, { exerciseId: 'chin_up', amount: 5, unit: 'reps', at: '2026-12-13T10:05:00Z' });
  assert.equal(listManual(kv)[0].exerciseId, 'chin_up');
  assert.equal(listManual(kv, 'bench_dips').length, 1);
  for (let i = 0; i < MANUAL_KEEP + 5; i++) addManual(kv, { exerciseId: 'x', amount: 1, unit: 'reps', at: 'now' });
  assert.equal(listManual(kv).length, MANUAL_KEEP);
});

test('bar side: right by default, remembered, junk ignored', async () => {
  const { loadBarSide, saveBarSide } = await import('./feedback.ts');
  const kv = mem();
  assert.equal(loadBarSide(kv), 'right');
  saveBarSide(kv, 'left');
  assert.equal(loadBarSide(kv), 'left');
  assert.equal(loadBarSide(mem({ 'pr.web.referee.v1': '{"barSide":"up"}' })), 'right');
  assert.equal(loadBarSide(mem({ 'pr.web.referee.v1': 'nope' })), 'right');
});

test('rep headline and subline', async () => {
  const { repHeadline, repSubline } = await import('./feedback.ts');
  assert.equal(repHeadline(12, null, null), '12');
  assert.equal(repHeadline(12, 20, null), '12 / 20');
  assert.equal(repHeadline(5, 60, 2), '10 s / 60 s');
  assert.equal(repSubline(12, 14, false), 'clean reps · 2 not counted');
  assert.equal(repSubline(1, 1, false), 'clean rep');
  assert.equal(repSubline(3, 3, true), 'held with good form');
});

test('rep line: a rejected rep always says why, in plain words', () => {
  const r = (valid: boolean, reason: string | null) => ({ rep_no: 3, valid, reason, form_score: 0.5, angles: {} });
  assert.equal(repLine(r(false, 'Not deep enough: lower your chest until your elbows reach 90°'), false),
    'Rep 3 not counted: Not deep enough. Lower your chest until your elbows reach 90°');
  assert.equal(repLine(r(false, null), false), 'Rep 3 not counted: Not counted');
  assert.equal(repLine(r(true, null), false), 'Rep 3 counted');
  assert.equal(repLine(r(true, 'Hips sagging: squeeze'), false), 'Rep 3 counted. Tip: Hips sagging');
  assert.equal(repLine(r(false, 'Body out of frame: keep your whole body in view'), true), 'Part 3 not counted: Body out of frame. Keep your whole body in view');
});

test('countdown: 3, 2, 1, then 0', () => {
  assert.deepEqual([0, 999, 1000, 2500, 2999, 3000, 9000].map((t) => countdownLeft(0, t)), [3, 3, 2, 1, 1, 0, 0]);
});
