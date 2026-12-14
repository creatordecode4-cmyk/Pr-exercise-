import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTO_GUIDE_MS, cantCount, guideKind, keyframes, pose, pushupPose, squatPose, type StuckInput } from './placement.ts';

const RAD = Math.PI / 180;
const angleAt = (a: number[], b: number[], c: number[]) => {
  const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]];
  return Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]))) / RAD;
};

test('placement: squats and push-ups have an animated guide; the rest wait for PART 2', () => {
  assert.equal(guideKind('squat'), 'squat');
  for (const id of ['pushup', 'knee_pushup', 'wide_pushup', 'diamond_pushup']) assert.equal(guideKind(id), 'pushup', id);
  for (const id of ['reverse_lunge', 'dip', 'pullup', 'plank', 'pike_pushup']) assert.equal(guideKind(id), null, id);
});

test('placement: the side squat figure has the knee angle it was drawn with', () => {
  for (const k of [178, 120, 70]) {
    const [legs] = squatPose(k, 'side').lines; // ankle, knee, hip, shoulder
    assert.ok(Math.abs(angleAt(legs[0], legs[1], legs[2]) - k) < 0.01, `${k}`);
  }
});

test('placement: the side push-up figure has the elbow angle it was drawn with', () => {
  for (const e of [170, 120, 85]) {
    const arm = pushupPose(e, 'side').lines[1]; // shoulder, elbow, wrist
    assert.ok(Math.abs(angleAt(arm[0], arm[1], arm[2]) - e) < 0.01, `${e}`);
  }
});

test('placement: from the front the hips go down and the thighs look shorter at the bottom', () => {
  const top = squatPose(178, 'front'), low = squatPose(70, 'front');
  const thigh = (p: ReturnType<typeof squatPose>) => p.lines[0][3][1] - p.lines[0][2][1]; // hip y - knee y
  assert.ok(thigh(low) < 0.5 * thigh(top));
  assert.ok(low.head[1] < top.head[1] - 0.2);
});

test('placement: every keyframe of a line has the same number of points (SVG can only tween those)', () => {
  for (const kind of ['squat', 'pushup'] as const) {
    for (const view of ['side', 'front'] as const) {
      const k = keyframes(kind, view, [50, 140], 80);
      assert.equal(k.lines.length, pose(kind, view, 0).lines.length);
      for (const values of k.lines) {
        const counts = values.split(';').map((v) => v.trim().split(' ').length);
        assert.equal(counts.length, 5);
        assert.ok(counts.every((c) => c === counts[0]), `${kind} ${view}: ${counts}`);
      }
      assert.equal(k.headY.split(';').length, 5);
      assert.ok([...k.lines.join(' ')].every((ch) => !/[a-zA-Z]/.test(ch) || ch === 'e') && !k.lines.join(' ').includes('NaN'));
    }
  }
});

const base: StuckInput = { stage: 'setup', countdown: null, reason: null, holdReason: 'hold', message: null, track: null, outOfFrame: 'out', inPosition: null };

test('placement: the guide shows itself only when counting is stuck, never on progress or a form tip', () => {
  assert.equal(cantCount({ ...base, reason: 'Hips not visible: move back a little' }), true);
  assert.equal(cantCount({ ...base, reason: 'hold' }), false, 'hold still = progress');
  assert.equal(cantCount({ ...base, reason: 'Hips not visible', countdown: 2 }), false, '3-2-1 running');
  assert.equal(cantCount({ ...base, reason: null }), false);
  const live = { ...base, stage: 'live' as const };
  assert.equal(cantCount({ ...live, message: { text: 'Feet not seen', tone: 'bad' }, track: 'Feet not seen' }), true);
  assert.equal(cantCount({ ...live, message: { text: 'out', tone: 'bad' } }), true);
  assert.equal(cantCount({ ...live, message: { text: 'Hips sagging', tone: 'bad' } }), false, 'a form fault is not a placement problem');
  assert.equal(cantCount({ ...live, message: { text: 'Good form', tone: 'calm' }, inPosition: false }), true);
  assert.equal(cantCount({ ...live, message: { text: 'Good form', tone: 'calm' }, inPosition: true }), false);
  assert.equal(cantCount({ ...base, stage: 'idle', reason: 'x' }), false);
  assert.ok(AUTO_GUIDE_MS >= 3000 && AUTO_GUIDE_MS <= 6000, 'a few seconds');
});
