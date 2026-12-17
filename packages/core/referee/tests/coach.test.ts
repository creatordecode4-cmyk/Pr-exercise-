// Camera coach (support/coach.ts): synthetic frames only. Thresholds are untested starting values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Frame, Joint } from '../types.ts';
import { COACH_TEXT, countTier, createCoach, edgeOf, type CoachOut } from '../support/coach.ts';

/** A standing person in picture heights: `top` = head y, `h` = body height (head to ankle), x centre 0.28 (aspect 9/16). */
const UPRIGHT: Partial<Record<Joint, [number, number]>> = {
  nose: [0, 0.05], left_eye: [0.01, 0.04], right_eye: [-0.01, 0.04], left_ear: [0.03, 0.05], right_ear: [-0.03, 0.05],
  left_shoulder: [0.1, 0.18], right_shoulder: [-0.1, 0.18], left_elbow: [0.12, 0.33], right_elbow: [-0.12, 0.33],
  left_wrist: [0.12, 0.46], right_wrist: [-0.12, 0.46], left_hip: [0.06, 0.5], right_hip: [-0.06, 0.5],
  left_knee: [0.06, 0.74], right_knee: [-0.06, 0.74], left_ankle: [0.06, 0.97], right_ankle: [-0.06, 0.97],
};
const ASPECT = 9 / 16;
function body(t: number, top: number, h: number, vis = 0.95): Frame {
  const j: Frame['j'] = {};
  for (const [k, [x, y]] of Object.entries(UPRIGHT) as [Joint, [number, number]][]) {
    const px = ASPECT / 2 + x * h, py = top + y * h;
    const inside = py >= 0 && py <= 1 && px >= 0 && px <= ASPECT;
    j[k] = [px, py, 0, inside ? vis : 0.1];
  }
  return { t, j };
}
function run(fr: (t: number) => Frame | null, secs: number, exercise: string, extra: Partial<Parameters<ReturnType<typeof createCoach>['push']>[0]> = {}) {
  const c = createCoach();
  const outs: CoachOut[] = [];
  for (let t = 0; t <= secs * 1000; t += 33) outs.push(c.push({ frame: fr(t), t, aspect: ASPECT, exercise, ...extra }));
  return outs;
}
const last = (o: CoachOut[]) => o[o.length - 1];

test('coach: whole body in view -> full mode, "Camera looks good"', () => {
  const o = last(run((t) => body(t, 0.05, 0.9), 3, 'reverse_lunge'));
  assert.equal(o.mode, 'full');
  assert.equal(o.message.key, 'ok');
});

test('coach: too close for lunges (knees and feet below the picture) -> knees cut off at the bottom edge', () => {
  const o = last(run((t) => body(t, 0.05, 1.5), 3, 'reverse_lunge'));
  assert.equal(o.message.text, COACH_TEXT.cut('knees', 'bottom'));
  assert.equal(o.mode, 'upper');
});

test('coach: pull-up phone too close below (shoulders above the picture) -> shoulders cut off at the top edge', () => {
  const o = last(run((t) => body(t, -0.4, 1.2), 3, 'pullup'));
  assert.equal(o.message.text, COACH_TEXT.cut('shoulders', 'top'));
});

test('coach: too far (tiny person) -> "Come a little closer"', () => {
  const o = last(run((t) => body(t, 0.4, 0.25), 3, 'reverse_lunge'));
  assert.equal(o.message.key, 'far');
});

test('coach: body off the right side -> named right edge', () => {
  const c = createCoach();
  let o!: CoachOut;
  for (let t = 0; t <= 3000; t += 33) {
    const f = body(t, 0.05, 0.9);
    for (const k of Object.keys(f.j) as Joint[]) if (k.startsWith('left_')) f.j[k] = [ASPECT + 0.05, f.j[k]![1], 0, 0.1];
    for (const k of ['left_knee', 'right_knee'] as Joint[]) f.j[k] = [ASPECT + 0.05, f.j[k]![1], 0, 0.1];
    o = c.push({ frame: f, t, aspect: ASPECT, exercise: 'reverse_lunge' });
  }
  assert.equal(o.message.text, COACH_TEXT.cut('knees', 'right'));
});

test('coach: empty scene -> "I can\'t see anyone"; approximate/manual offered after ~10 s, bigger manual button after ~5 s', () => {
  const o = run(() => null, 12, 'pullup');
  assert.equal(last(o).message.key, 'nobody');
  const at = (ms: number) => o[Math.round(ms / 33)];
  assert.equal(at(4000).bigManual, false);
  assert.equal(at(5500).bigManual, true);
  assert.equal(at(9000).offerApprox, false);
  assert.equal(at(10500).offerApprox, true);
});

test('coach: several people -> one message, ranked above a cut-off part', () => {
  assert.equal(last(run((t) => body(t, 0.05, 1.5), 3, 'reverse_lunge', { people: 2 })).message.key, 'several');
});

test('coach: one message at a time, each held >= 2 s, the same one again at most once per ~8 s', () => {
  // The knees flick in and out of the picture every 1.5 s for 40 s.
  const o = run((t) => body(t, 0.05, Math.floor(t / 1500) % 2 ? 1.5 : 0.9), 40, 'reverse_lunge');
  const runs: { key: string; from: number; to: number }[] = [];
  o.forEach((x, i) => {
    const r = runs[runs.length - 1];
    if (!r || r.key !== x.message.text) runs.push({ key: x.message.text, from: i * 33, to: i * 33 }); else r.to = i * 33;
  });
  const cut = runs.filter((r) => r.key === COACH_TEXT.cut('knees', 'bottom'));
  assert.ok(cut.length >= 1, 'the cut message is shown');
  for (let i = 1; i < cut.length; i++) assert.ok(cut[i].from - cut[i - 1].to >= 8000 - 40, `repeat after ${cut[i].from - cut[i - 1].to} ms`);
  for (const r of runs.slice(0, -1)) assert.ok(r.to - r.from >= 2000 - 70, `${r.key} held ${r.to - r.from} ms`);
});

test('coach: a joint flickering between 0.45 and 0.55 visibility once seen stays seen (0.6 admit / 0.4 drop)', () => {
  const o = last(run((t) => body(t, 0.05, 0.9, t < 1500 ? 0.95 : t % 66 ? 0.45 : 0.55), 4, 'reverse_lunge'));
  assert.equal(o.mode, 'full');
});

test('coach: Front/Side/Back label holds ~1 s against flicker; "unsure" when nobody is seen', () => {
  const c = createCoach();
  let o!: CoachOut;
  for (let t = 0; t <= 3000; t += 33) o = c.push({ frame: body(t, 0.05, 0.9), t, aspect: ASPECT, exercise: 'pullup', view: 'front' });
  assert.equal(o.view, 'front');
  const seen: string[] = [];
  for (let t = 3033; t <= 6000; t += 33) { o = c.push({ frame: body(t, 0.05, 0.9), t, aspect: ASPECT, exercise: 'pullup', view: Math.floor(t / 300) % 2 ? 'side' : 'front' }); seen.push(o.view); }
  assert.ok(seen.every((v) => v === 'front'), 'flicker every 300 ms never changes the label');
  for (let t = 6033; t <= 8000; t += 33) o = c.push({ frame: null, t, aspect: ASPECT, exercise: 'pullup', view: null });
  assert.equal(o.view, 'unsure');
});

test('edges and count tiers', () => {
  assert.equal(edgeOf(0.2, 0.01, ASPECT), 'top');
  assert.equal(edgeOf(0.2, 0.99, ASPECT), 'bottom');
  assert.equal(edgeOf(0.2, 0.5, ASPECT), null);
  assert.equal(countTier({ rangeBased: false }), 'verified');
  assert.equal(countTier({ rangeBased: true }), 'approximate');
  assert.equal(countTier({ rangeBased: false, manual: true }), 'manual');
});
