import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTO_GUIDE_MS, cantCount, GUIDE_TEXT, dipPose, guideKind, keyframes, lungePose, pose, pullupPose, pushupPose, squatPose, type StuckInput } from './placement.ts';

const RAD = Math.PI / 180;
const angleAt = (a: number[], b: number[], c: number[]) => {
  const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]];
  return Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]))) / RAD;
};

test('placement: squats, push-ups, pull-ups, dips and lunges have an animated guide; the rest none yet', () => {
  assert.equal(guideKind('reverse_lunge', 'forward_lunge'), 'lunge');
  assert.equal(guideKind('reverse_lunge', 'walking_lunge'), 'lunge');
  assert.equal(guideKind('squat'), 'squat');
  for (const id of ['pushup', 'knee_pushup', 'wide_pushup', 'diamond_pushup']) assert.equal(guideKind(id), 'pushup', id);
  assert.equal(guideKind('pullup'), 'pullup');
  assert.equal(guideKind('dip'), 'dip');
  assert.equal(guideKind('dip', 'parallel_dips'), 'dip');
  for (const id of ['bench_dips', 'chair_dips']) assert.equal(guideKind('dip', id), null, `${id}: hands behind, not the bars picture`);
  for (const id of ['plank', 'pike_pushup']) assert.equal(guideKind(id), null, id);
});

test('placement: pull-up and dip figures keep the hands on the bar and have the elbow angle drawn', () => {
  for (const view of ['side', 'front'] as const) {
    for (const e of [170, 110, 40]) {
      const p = pullupPose(e, view), arm = p.lines[1]; // shoulder, elbow, wrist
      assert.ok(Math.abs(angleAt(arm[0], arm[1], arm[2]) - e) < 0.5, `pull-up ${view} ${e}`);
      assert.equal(arm[2][1], 2.2, 'hand on the bar');
    }
    // chin over the bar at the top, well under it at the dead hang
    assert.ok(pullupPose(40, view).head[1] > 2.2 && pullupPose(170, view).head[1] < 2.0, view);
    for (const e of [170, 90]) {
      const p = dipPose(e, view), arm = p.lines[1];
      // From the front the upper arm points away from the phone, so only the side figure keeps the true angle.
      if (view === 'side') assert.ok(Math.abs(angleAt(arm[0], arm[1], arm[2]) - e) < 0.5, `dip ${view} ${e}`);
      assert.equal(arm[2][1], 1.1, 'hand on the bars');
    }
    assert.ok(dipPose(90, view).head[1] < dipPose(170, view).head[1] - 0.15, 'shoulders go down');
  }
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
  for (const kind of ['squat', 'pushup', 'pullup', 'dip', 'lunge'] as const) {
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
  // Pull-ups/dips: hanging in plain view but not "in position" yet is not a camera problem; lost from view still is.
  assert.equal(cantCount({ ...live, message: { text: 'Hang from the bar', tone: 'calm' }, inPosition: false, onBar: true }), false);
  assert.equal(cantCount({ ...live, message: { text: 'out', tone: 'bad' }, inPosition: false, onBar: true }), true);
  assert.ok(AUTO_GUIDE_MS >= 3000 && AUTO_GUIDE_MS <= 6000, 'a few seconds');
});

test('placement: pull-up and dip guides say a floor camera works when shoulders and elbows are seen', () => {
  for (const k of ['pullup', 'dip'] as const) assert.match(GUIDE_TEXT[k].distance, /floor looking up works if shoulders and elbows are visible, 1\.5-2 m away is best/);
});

test('placement: the lunge guide steps out first, then the hips go down; text says side view, 2 m, front works too', () => {
  const top = lungePose(0, 'side'), mid = lungePose(0.3, 'side'), low = lungePose(1, 'side');
  const feet = (p: ReturnType<typeof lungePose>) => p.lines[0][1][0] - p.lines[1][1][0]; // front ankle x - back ankle x
  assert.ok(feet(top) < 0.01 && feet(mid) > 0.7, `${feet(top)} ${feet(mid)}`);
  assert.ok(low.lines[0][3][1] < 0.6 && top.lines[0][3][1] > 0.95, 'hips from about 1 m down to about knee height');
  assert.ok(lungePose(1, 'front').head[1] < lungePose(0, 'front').head[1] - 0.3);
  assert.match(GUIDE_TEXT.lunge.distance, /Side view, whole body in frame, 2 m away/);
  assert.match(GUIDE_TEXT.lunge.front, /Front view works too/);
});
