// Pull-ups with the phone BEHIND the user, on the floor, tilted UP at the back (tests/back-low.ts).
// SYNTHETIC ONLY: stick bodies through a pinhole camera (tests/cycle-cam.ts). No real back-view video was available.
// Every run: wrists cut off at the top (wristsCut) or near it, nose never seen, ears seen; variants swap ALL left/right
// labels, flip them for a frame now and then (whole body, or the arms only), add noise, or dim the arm joints (backlit).
//
// Counted, missed and phantom are reported separately (node --test shows them as diagnostics):
//   counted = reps judged valid; missed = reps done but not counted; phantom = attempts beyond the reps done.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PULLUP_REASONS, RANGE_BACK_LABEL, SUPPORT, createSession, drawableFrame, pullup, type Frame } from '../index.ts';
import { createChirality } from '../support/chirality.ts';
import { BACK_CAMS, cameraSet, runCam, swapLabels } from './cycle-cam.ts';


import { CASES, VARIANTS, play } from './back-low.ts';

const SEEDS = [1, 2, 3];
// Exact for these. The label-flicker ones may miss at most one rep in a run, the backlit one at most two (measured:
// 3 shallow reps, landscape camera, seed 1 missed 2 of 3 with the arm joints dimmed). Never a phantom.
const EXACT = new Set(['clean', 'swapped', 'noisy']);
const MAX_MISSED: Record<string, number> = { flicker: 1, armsFlip: 1, backlit: 2 };

for (const c of CASES) {
  test(`back + low camera, ${c.name}: ${c.want} counted, 0 phantom (4 cameras x ${Object.keys(VARIANTS).length} variants x 3 seeds)`, (t) => {
    const rows: string[] = [];
    for (const cam of Object.keys(BACK_CAMS)) {
      const cells: string[] = [];
      for (const v of Object.keys(VARIANTS)) {
        let cnt = 0, miss = 0, ph = 0;
        for (const seed of SEEDS) {
          const o = play(cam, v, c, seed);
          const at = `${cam} ${v} seed ${seed}`;
          cnt += o.counted; miss += o.missed; ph += o.phantom;
          if (c.want === 0) assert.equal(o.attempts, 0, `${at}: no attempt at all`);
          assert.equal(o.phantom, 0, `${at}: phantom`);
          if (EXACT.has(v)) assert.equal(o.counted, c.want, `${at}: counted`);
          else assert.ok(o.missed <= MAX_MISSED[v], `${at}: missed ${o.missed}`);
          // Seen from behind the chin cannot be judged: never that reason.
          assert.ok(o.r.reps.every((r) => r.reason !== PULLUP_REASONS.chin), `${at}: chin reason`);
        }
        cells.push(`${v} ${cnt}/${miss}/${ph}`);
      }
      rows.push(`${cam.padEnd(10)} counted/missed/phantom: ${cells.join('  ')}`);
    }
    for (const r of rows) t.diagnostic(r);
  });
}

test('back + low camera: the view is "back", counted by range with the back-view label, pitch estimated', () => {
  const want: Record<string, number> = { guide: 30, wristsCut: 18, steep: 38, landscape: 40 };
  for (const [cam, pitch] of Object.entries(want)) {
    const C = BACK_CAMS[cam];
    const frames = cameraSet('pullup', [{}, {}], { cam: C, seed: 1, ears: true });
    const { lives, reps } = runCam('pullup', frames, C.aspect ?? 9 / 16);
    const counting = lives.filter((l) => l.rangeBased);
    assert.ok(counting.length > 0, `${cam}: range-based while counting`);
    assert.ok(counting.every((l) => l.view === 'back' && l.rangeLabel === RANGE_BACK_LABEL), `${cam}: back view label`);
    const ps = lives.map((l) => l.debug.pitch_deg).filter((v): v is number => typeof v === 'number');
    assert.ok(ps.length > 0, `${cam}: a pitch estimate`);
    for (const p of ps) assert.ok(Math.abs(p - pitch) <= 5, `${cam}: pitch ${p} vs ${pitch}`);
    assert.ok(lives.some((l) => l.debug.low_camera === true), `${cam}: low camera`);
    assert.ok(lives.some((l) => typeof l.debug.signals === 'string' && /a shoulders 1/.test(l.debug.signals as string)), `${cam}: signals logged`);
    assert.equal(reps.filter((r) => r.valid).length, 2, cam);
  }
  assert.equal(RANGE_BACK_LABEL, 'Counted by your range (back view, bar position estimated)');
});

test('camera pitch: the motion sensor wins over the body estimate; a level phone is not "low"', () => {
  const C = BACK_CAMS.guide;
  const s = createSession(pullup, C.aspect ?? 9 / 16, { support: true, anyAngle: true });
  const frames = cameraSet('pullup', [{}], { cam: C, seed: 1, ears: true });
  const half = Math.floor(frames.length / 2);
  const at = (i: number) => s.push(frames[i]).debug;
  for (let i = 0; i < half; i++) at(i);
  assert.equal(at(half).pitch_src, 'body');
  s.setCameraPitch(5);
  let d = at(half + 1);
  assert.equal(d.pitch_deg, 5); assert.equal(d.pitch_src, 'sensor'); assert.equal(d.low_camera, false);
  s.setCameraPitch(SUPPORT.BACK.LOW_PITCH_DEG);
  assert.equal(at(half + 2).low_camera, true);
  s.setCameraPitch(null);
  d = at(half + 3);
  assert.equal(d.pitch_src, 'body');
});

test('label lock: all labels swapped from one frame on are swapped back; single-frame flips too; side-on pairs kept', () => {
  const frames = cameraSet('pullup', [{}], { cam: BACK_CAMS.guide, seed: 1, ears: true });
  const lock = createChirality();
  const x = (f: Frame, j: 'left_shoulder' | 'left_elbow') => f.j[j]![0];
  let wrong = 0;
  frames.forEach((f, i) => {
    // The whole body's labels swapped for good half-way, plus one-frame flips every 25 frames.
    const swapped = i >= frames.length / 2 !== (i > 0 && i % 25 === 0);
    const out = lock.push(swapped ? swapLabels(f) : f);
    if (f.j.left_shoulder && f.j.left_shoulder[3] > 0.3 && Math.abs(x(out, 'left_shoulder') - x(f, 'left_shoulder')) > 1e-9) wrong++;
  });
  assert.equal(wrong, 0, 'every frame keeps the first labelling');
  assert.ok(lock.swaps > 0);
  // Two joints of a pair on top of each other (side-on): never swapped, whatever comes next.
  const side = createChirality();
  const at = (t: number, l: number, r: number): Frame => ({ t, j: { left_shoulder: [l, 0.5, 0, 1], right_shoulder: [r, 0.5, 0, 1] } });
  side.push(at(0, 0.5, 0.505));
  assert.equal(side.push(at(33, 0.505, 0.5)).j.left_shoulder![0], 0.505);
});

test('known limit (synthetic): phone 1.2 m behind, too close: a shoulder leaves the picture at the top, reps are missed, never invented', () => {
  // The placement guide says 1.5-2 m. Measured here so a change shows up.
  const cam = { ...BACK_CAMS.guide, pos: [0, 0.05, -1.2] as [number, number, number], at: [0, 0.05 + 1.2 * Math.tan((25 * Math.PI) / 180), 0] as [number, number, number] };
  for (const seed of SEEDS) {
    const frames = cameraSet('pullup', [{}, {}, {}, {}], { cam, seed, ears: true });
    const { reps } = runCam('pullup', frames, 9 / 16);
    assert.ok(reps.length <= 4, `seed ${seed}: no phantom`);
    assert.ok(reps.filter((r) => r.valid).length >= 1, `seed ${seed}`);
  }
});

test('stick figure from behind: no face is drawn, hidden hips are never invented, labels do not change what is drawn', () => {
  const frames = cameraSet('pullup', [{}], { cam: BACK_CAMS.wristsCut, seed: 1, ears: true });
  const f = frames[Math.floor(frames.length / 3)];
  // A detector still guesses a nose on the back of the head: give it one, seen.
  const withNose: Frame = { ...f, j: { ...f.j, nose: [0.28, 0.3, 0, 0.9], left_eye: [0.27, 0.29, 0, 0.9] } };
  const d = drawableFrame(withNose, 9 / 16, false, true);
  for (const k of ['nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear'] as const) assert.equal(d.j[k], undefined, k);
  // Hips out of the picture (low camera, hips hidden): none drawn.
  const noHips: Frame = { ...f, j: Object.fromEntries(Object.entries(f.j).filter(([k]) => !/hip|knee|ankle|heel|foot/.test(k))) as Frame['j'] };
  const h = drawableFrame(noHips, 9 / 16, false, true);
  assert.ok(!Object.keys(h.j).some((k) => /hip|knee|ankle/.test(k)));
  // All labels swapped: the same set of points is drawn (the drawing joins left to left, right to right).
  const pts = (fr: Frame) => Object.values(fr.j).map((l) => `${l![0].toFixed(4)},${l![1].toFixed(4)}`).sort().join(' ');
  assert.equal(pts(drawableFrame(swapLabels(f), 9 / 16, false, true)), pts(drawableFrame(f, 9 / 16, false, true)));
});
