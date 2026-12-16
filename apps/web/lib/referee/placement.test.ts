import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTO_GUIDE_MS, BACK_LOW_TIP, cantCount, GUIDE_TEXT, dipPose, guideKind, guideViews, keyframes, lungePose, pose, pullupBackLowPose, pullupPose, pushupPose, squatPose, type StuckInput } from './placement.ts';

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

test('placement: pull-ups add a "Behind you, low" picture; the others keep side and front', () => {
  assert.deepEqual(guideViews('pullup'), ['side', 'front', 'back']);
  for (const k of ['squat', 'pushup', 'dip', 'lunge'] as const) assert.deepEqual(guideViews(k), ['side', 'front']);
  const t = GUIDE_TEXT.pullup.back!;
  for (const words of ['1.5-2 m behind you', 'on the floor', 'tilted up', 'hands on the bar', 'Light in front of the camera', 'not a window behind you', 'Whole upper body']) {
    assert.ok(t.includes(words), words);
  }
  assert.ok(!/chin/i.test(t) && !/chin/i.test(BACK_LOW_TIP), 'never promises chin over bar');
});

test('placement: the "Behind you, low" figure is seen from below (legs near and big, hands at the bar far and small), tweens, rises', () => {
  const k = keyframes('pullup', 'back', [50, 144], 58);
  for (const values of k.lines) {
    const counts = values.split(';').map((v) => v.trim().split(' ').length);
    assert.ok(counts.every((c) => c === counts[0]));
  }
  assert.ok(!k.lines.join(' ').includes('NaN'));
  const hang = pullupBackLowPose(170), front = pullupPose(170, 'front');
  const span = (l: number[][]) => Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]);
  // lines: [bar, arm, leg, arm, leg, ...]: the leg (hip to ankle) over the arm (shoulder to wrist), front vs low.
  const ratio = (p: typeof hang) => span(p.lines[2]) / span(p.lines[1]);
  assert.ok(ratio(hang) > 1.3 * ratio(front), `perspective: ${ratio(hang).toFixed(2)} vs ${ratio(front).toFixed(2)}`);
  // At the top of the pull the shoulders (and the head) are higher in the picture than at the hang.
  assert.ok(pullupBackLowPose(40).head[1] > hang.head[1]);
  // The bar stays put.
  assert.deepEqual(pullupBackLowPose(40).lines[0], hang.lines[0]);
});
