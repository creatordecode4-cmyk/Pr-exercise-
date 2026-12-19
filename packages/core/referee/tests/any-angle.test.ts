// Push-ups judged from any camera angle (front or side), from synthetic 3D push-ups.
// A push-up is built in body space (forward, up, lateral), then seen by a camera from the side or from the front:
// the picture points are an orthographic projection, the world points are the same body in camera axes
// (x right, y down, z away), origin between the hips, like MediaPipe's world landmarks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANY_ANGLE, createIntegrity, createSession, createViewTracker, poseView, pushup, TOO_FAST } from '../index.ts';
import type { Frame, Joint, Landmark, Vec } from '../types.ts';

type View = 'side' | 'front';
type B = [f: number, u: number, l: number]; // forward (head direction), up, lateral (person's left = +)
const UPPER = 0.3, FORE = 0.27, HAND = 0.22, BODY = 1.45;

/** The body at an elbow angle (degrees). `sag` drops the hips (m). Wrists on the floor under the shoulders. */
function body(elbowDeg: number, sag = 0): Partial<Record<Joint, B>> {
  const th = (elbowDeg * Math.PI) / 180;
  const out: Partial<Record<Joint, B>> = {};
  for (const [side, l] of [['left', HAND], ['right', -HAND]] as const) {
    const wrist: B = [0, 0, l];
    const elbow: B = [0, FORE, l]; // forearm vertical
    // upper arm: angle th with the forearm (elbow -> wrist = down); bends back toward the feet
    const shoulder: B = [elbow[0] - UPPER * Math.sin(th), elbow[1] - UPPER * Math.cos(th), l];
    out[`${side}_wrist`] = wrist; out[`${side}_elbow`] = elbow; out[`${side}_shoulder`] = shoulder;
  }
  const s = out.left_shoulder!;
  const ankle: B = [s[0] - BODY, 0.05, 0];
  const lerp = (k: number, extra = 0): B => [s[0] + (ankle[0] - s[0]) * k, s[1] + (ankle[1] - s[1]) * k - extra, 0];
  for (const [side, l] of [['left', 0.12], ['right', -0.12]] as const) {
    const hip = lerp(0.45, sag), knee = lerp(0.72, sag / 2), an = ankle;
    out[`${side}_hip`] = [hip[0], hip[1], l]; out[`${side}_knee`] = [knee[0], knee[1], l]; out[`${side}_ankle`] = [an[0], an[1], l];
  }
  out.nose = [s[0] + 0.2, s[1] + 0.08, 0];
  return out;
}

/** Camera axes of a body point. Side: camera at the person's left. Front: camera on the floor ahead of the head. */
function toCamera(p: B, view: View): Vec {
  return view === 'side' ? [p[0], -p[1], -p[2]] : [-p[2], -p[1], -p[0]];
}

/** One frame as the camera sees it. `world` false = a camera without 3D. */
function frame(t: number, elbowDeg: number, view: View, { world = true, sag = 0, noise = 0 } = {}): Frame {
  const b = body(elbowDeg, sag);
  const hips = [b.left_hip!, b.right_hip!].map((p) => toCamera(p, view));
  const origin: Vec = [(hips[0][0] + hips[1][0]) / 2, (hips[0][1] + hips[1][1]) / 2, (hips[0][2] + hips[1][2]) / 2];
  const j: Frame['j'] = {}, w: NonNullable<Frame['w']> = {};
  let k = 0;
  for (const [name, p] of Object.entries(b) as [Joint, B][]) {
    const c = toCamera(p, view);
    const n = () => noise * Math.sin(t * 0.37 + (k++) * 1.7); // deterministic wobble
    // picture: 0.5 m per 0.25 picture heights, centred; y down already
    const x = 0.9 + c[0] * 0.5 + n(), y = 0.55 + c[1] * 0.5 + n();
    // side-on, the far (right) side is half hidden; facing, the legs hide behind the body
    const vis = view === 'side' ? (name.startsWith('right_') ? 0.6 : 0.95)
      : /hip|knee|ankle/.test(name) ? 0.55 : 0.95;
    j[name] = [x, y, c[2], vis] as Landmark;
    w[name] = [c[0] - origin[0] + n(), c[1] - origin[1] + n(), c[2] - origin[2] + n()];
  }
  return world ? { t, j, w } : { t, j };
}

/** A set: hold the top, then reps (bottom elbow angle each, 1.6 s each), then hold. 20 fps. */
function set(view: View, bottoms: number[], opts: { world?: boolean; sag?: number; seconds?: number; noise?: number } = {}): Frame[] {
  const out: Frame[] = [];
  let t = 0;
  const push = (e: number) => { out.push(frame(t, e, view, opts)); t += 50; };
  for (let i = 0; i < 20; i++) push(172);
  for (const bottom of bottoms) {
    const n = Math.round((opts.seconds ?? 1.6) * 20);
    for (let i = 0; i < n; i++) push(172 - ((172 - bottom) * (1 - Math.cos((2 * Math.PI * i) / n))) / 2);
    for (let i = 0; i < 8; i++) push(172);
  }
  return out;
}

const run = (frames: Frame[], anyAngle = true) => {
  const s = createSession(pushup, 16 / 9, { anyAngle });
  let live = s.live;
  for (const f of frames) live = s.push(f);
  return { reps: s.finish().reps, live };
};

test('any angle: the synthetic body has the elbow angle it was built with (3D)', () => {
  for (const e of [170, 120, 80]) {
    const f = frame(0, e, 'front');
    const [s, el, w] = (['left_shoulder', 'left_elbow', 'left_wrist'] as const).map((k) => f.w![k]!);
    const u = s.map((v, i) => v - el[i]), v = w.map((x, i) => x - el[i]);
    const a = (Math.acos(u.reduce((m, x, i) => m + x * v[i], 0) / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI;
    assert.ok(Math.abs(a - e) < 0.01, `${a} vs ${e}`);
  }
});

test('any angle: from the front the 2D elbow angle is useless (why 3D is needed)', () => {
  const f = frame(0, 80, 'front');
  const [s, e, w] = (['left_shoulder', 'left_elbow', 'left_wrist'] as const).map((k) => f.j[k]!);
  const u = [s[0] - e[0], s[1] - e[1]], v = [w[0] - e[0], w[1] - e[1]];
  const a2 = (Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI;
  assert.ok(Math.abs(a2 - 80) > 60, `2D reads ${a2.toFixed(0)}° for a real 80°`);
});

for (const view of ['front', 'side'] as const) {
  test(`any angle, ${view} view: good reps count`, () => {
    const { reps, live } = run(set(view, [80, 80, 80], { noise: 0.002 }));
    assert.equal(reps.length, 3);
    assert.ok(reps.every((r) => r.valid), JSON.stringify(reps.map((r) => r.reason)));
    assert.equal(live.view, view);
  });

  test(`any angle, ${view} view: a shallow rep does not count, with the reason`, () => {
    const { reps } = run(set(view, [80, 120, 80]));
    assert.equal(reps.length, 3);
    assert.deepEqual(reps.map((r) => r.valid), [true, false, true]);
    assert.match(reps[1].reason!, /Not deep enough/);
  });

  test(`any angle, ${view} view: no movement, no reps`, () => {
    const frames: Frame[] = [];
    for (let t = 0; t < 8000; t += 50) frames.push(frame(t, 170, view, { noise: 0.004 }));
    assert.equal(run(frames).reps.length, 0);
  });

  test(`any angle, ${view} view: sagging hips fail (3D body line)`, () => {
    const { reps } = run(set(view, [80, 80], { sag: 0.18 }));
    assert.equal(reps.length, 2);
    assert.ok(reps.every((r) => !r.valid && /Hips sagging/.test(r.reason!)), JSON.stringify(reps.map((r) => r.reason)));
  });

  test(`any angle, ${view} view: too fast still does not count (0.8 s rule)`, () => {
    const { reps } = run(set(view, [80, 80, 80], { seconds: 0.35 }));
    assert.ok(reps.slice(1).every((r) => !r.valid && r.reason === TOO_FAST), JSON.stringify(reps.map((r) => r.reason)));
  });
}

test('any angle: no lockout at the top is still flagged', () => {
  const frames: Frame[] = [];
  let t = 0;
  for (let i = 0; i < 20; i++) frames.push(frame((t += 50), 172, 'front'));
  for (let r = 0; r < 3; r++) { // 135° <-> 80°, never straight
    for (let i = 0; i < 32; i++) frames.push(frame((t += 50), 135 - (55 * (1 - Math.cos((2 * Math.PI * i) / 32))) / 2, 'front'));
  }
  const { reps } = run(frames);
  assert.ok(reps.length >= 1 && reps.every((r) => !r.valid), JSON.stringify(reps.map((r) => r.reason)));
});

test('front view without 3D: shoulder drop stands in for depth (good counts, shallow does not, still = none)', () => {
  const good = run(set('front', [80, 80], { world: false }));
  assert.equal(good.reps.filter((r) => r.valid).length, 2, JSON.stringify(good.reps));
  const shallow = run(set('front', [140], { world: false }));
  assert.ok(shallow.reps.every((r) => !r.valid), JSON.stringify(shallow.reps));
  const still: Frame[] = [];
  for (let t = 0; t < 6000; t += 50) still.push(frame(t, 170, 'front', { world: false, noise: 0.003 }));
  assert.equal(run(still).reps.length, 0);
});

test('without the option, the side-view rules are unchanged (the phone app path)', () => {
  // facing the camera with the old rules: no reps are counted (counting paused) and the hint says "turn sideways"
  // (it fades after a few seconds, so it is checked on the frames, not only the last one); side-on it counts as before
  const front = run(set('front', [80, 80]), false);
  assert.equal(front.reps.length, 0);
  assert.equal(front.live.countingPaused, true);
  const side = run(set('side', [80, 120, 80]), false);
  assert.deepEqual(side.reps.map((r) => r.valid), [true, false, true]);
  assert.equal(side.live.view, null);
});

test('view tracker: front and side, steady in between', () => {
  const v = createViewTracker();
  assert.equal(v(poseView(frame(0, 170, 'front'))), 'front');
  assert.equal(v(poseView(frame(0, 170, 'side'))), 'side');
  assert.ok(ANY_ANGLE.SIDE_ON < ANY_ANGLE.FRONT_ON);
});

test('any angle: hidden hips and feet (phone on the floor, facing it) do not flag the set; the arms still do', () => {
  const arms = { nose: [0.67, 0.3, 0, 0.9], left_shoulder: [0.55, 0.45, 0, 0.9], right_shoulder: [0.8, 0.45, 0, 0.9],
    left_elbow: [0.5, 0.6, 0, 0.9], right_elbow: [0.85, 0.6, 0, 0.9], left_wrist: [0.5, 0.8, 0, 0.9], right_wrist: [0.85, 0.8, 0, 0.9] };
  const anyEx = { ...pushup, joints: pushup.anyAngle!.joints };
  const run = (ex: typeof pushup, j: Record<string, number[]>) => {
    const integ = createIntegrity(ex, 4 / 3);
    for (let t = 0; t <= 1500; t += 33) integ.push({ t, j } as never);
    return integ.flags.out_of_frame;
  };
  assert.equal(run(anyEx, arms), 0);
  assert.equal(run(pushup, arms), 1); // the old side-on rules want hips and feet in view
  const { left_wrist: _l, right_wrist: _r, ...noHands } = arms;
  assert.equal(run(anyEx, noHands), 1);
});
