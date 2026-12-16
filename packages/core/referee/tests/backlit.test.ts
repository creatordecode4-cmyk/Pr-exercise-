// Backlit / silhouette scenes: the gate says WHY it has not started, relaxes for low visibility, can be armed by hand,
// and still never makes an attempt from walking, wobbling or getting on. SYNTHETIC: a 3D stick body through a pinhole
// phone camera (tests/cycle-cam.ts) with visibility forced low (0.35–0.65, random per frame) and some frames' arms
// thrown about (the flickering figure). Real MediaPipe output on a backlit video may differ.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, dip, GATE_TIPS, PLACE_TIP, pullup, SUPPORT, type Frame, type LightFlags, type Live } from '../index.ts';
import { CAMS, cameraSet, showReps, type Plan, type Rep, type Shot } from './cycle-cam.ts';

type Kind = 'pullup' | 'dip';
const FOUR: Rep[] = [{}, {}, {}, {}];
const DIM: NonNullable<Shot['dim']> = { lo: 0.35, hi: 0.65, flicker: 0.3, throwBy: 0.15 };

/** Runs a set; `light` is told to the session from the start; `press` = seconds at which the user presses the manual arm. */
function run(kind: Kind, cam: string, reps: Rep[], o: { dim?: Shot['dim']; plan?: Plan; light?: LightFlags; press?: number; seed?: number; frames?: (f: Frame[]) => Frame[] } = {}) {
  const pose = CAMS[cam][kind];
  let frames = cameraSet(kind, reps, { cam: pose, seed: o.seed ?? 1, dim: o.dim }, o.plan ?? {});
  if (o.frames) frames = o.frames(frames);
  const s = createSession(kind === 'pullup' ? pullup : dip, pose.aspect ?? 9 / 16, { support: true, anyAngle: true });
  if (o.light) s.setLight(o.light);
  let pressed = false;
  const lives: Live[] = [];
  for (const f of frames) {
    if (o.press !== undefined && !pressed && f.t >= o.press * 1000) { s.armNow(); pressed = true; }
    lives.push(s.push(f));
  }
  return { reps: s.finish().reps, lives, frames, trace: s.trace ?? [] };
}
const counted = (r: { reps: { valid: boolean }[] }) => r.reps.filter((x) => x.valid).length;

// ---------- the real failure, synthetic ----------

for (const kind of ['pullup', 'dip'] as const) {
  for (const cam of ['back', 'floor', 'front', 'side'] as const) {
    test(`${kind}, ${cam} camera, backlit silhouette (visibility 0.35–0.65, 30% flickering frames): 4 reps = 4 counted`, () => {
      const r = run(kind, cam, FOUR, { dim: DIM });
      assert.equal(counted(r), 4, showReps(r.reps));
      assert.equal(r.reps.length, 4, 'no extra attempts');
      assert.ok(r.trace.some((x) => x.relaxed), 'relaxed thresholds used');
    });
  }
}

test('good light: 4 clean reps still = 4 counted, thresholds not relaxed', () => {
  for (const kind of ['pullup', 'dip'] as const) {
    const r = run(kind, 'front', FOUR);
    assert.equal(counted(r), 4, `${kind}: ${showReps(r.reps)}`);
    assert.ok(r.trace.every((x) => !x.relaxed), `${kind}: never relaxed`);
  }
});

// ---------- the reason, in plain words ----------

const tipsBetween = (r: ReturnType<typeof run>, a: number, b: number) => r.lives.filter((_, i) => r.frames[i].t >= a && r.frames[i].t < b).map((l) => l.tip);
const mostly = (tips: (string | null)[], want: string) => tips.filter((t) => t === want).length >= 0.6 * tips.length;

test('reason: standing with the arms down = "Arms need to be up on the bar" (not the old "Hang from the bar")', () => {
  const r = run('pullup', 'front', [], { plan: { stand: 3, settle: 0.3 } });
  assert.ok(mostly(tipsBetween(r, 1200, 2800), GATE_TIPS.armsPullup), JSON.stringify([...new Set(tipsBetween(r, 1200, 2800))]));
});

test('reason: someone walking about = "Person is moving around"', () => {
  const r = run('pullup', 'front', [], { plan: { walk: 4, stand: 0.2, settle: 0.3 } });
  assert.ok(mostly(tipsBetween(r, 1500, 3800), GATE_TIPS.moving), JSON.stringify([...new Set(tipsBetween(r, 1500, 3800))]));
});

test('reason: the lighting check says backlit = the lighting tip while not armed; then it counts anyway', () => {
  const r = run('pullup', 'back', FOUR, { dim: DIM, light: { backlit: true, dark: false } });
  const before = r.lives.slice(0, r.lives.findIndex((l) => l.inPosition === true) + 1);
  assert.ok(before.some((l) => l.tip === GATE_TIPS.light), 'light tip shown');
  assert.equal(counted(r), 4, showReps(r.reps));
});

test('reason: the lighting tip is shown once (LIGHT.TIP_MS), then the real reason (arms down) takes over', () => {
  const r = run('pullup', 'front', [], { plan: { stand: 9, settle: 0.3 }, light: { backlit: true, dark: false } });
  const first = r.frames.find((f) => Object.keys(f.j).length)!.t;
  const tip = SUPPORT.LIGHT.TIP_MS;
  assert.ok(tipsBetween(r, first + 500, first + tip - 500).includes(GATE_TIPS.light), 'light tip at first');
  const later = tipsBetween(r, first + tip + 1500, first + 8500);
  assert.ok(!later.includes(GATE_TIPS.light), 'light tip not repeated');
  assert.ok(mostly(later, GATE_TIPS.armsPullup), JSON.stringify([...new Set(later)]));
  assert.equal(r.reps.length, 0);
});

test('reason: elbows placed but barely seen (0.3) = "I can’t see your shoulders and elbows well"; not placed = "move the phone"', () => {
  const lowElbows = (v: number) => (fs: Frame[]) => fs.map((f) => ({ ...f, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, /elbow/.test(k) ? [l![0], l![1], l![2], v] : l])) as Frame['j'] }));
  const seen = run('pullup', 'front', [], { plan: { settle: 4 }, frames: lowElbows(0.3) });
  const hang = tipsBetween(seen, 2500, 5000);
  assert.ok(mostly(hang, GATE_TIPS.parts), JSON.stringify([...new Set(hang)]));
  const gone = run('pullup', 'front', [], { plan: { settle: 4 }, frames: lowElbows(0.1) });
  assert.ok(mostly(tipsBetween(gone, 2500, 5000), PLACE_TIP));
});

test('reason: shown one at a time (no switching every frame) and in the trace / debug', () => {
  const r = run('pullup', 'back', [], { dim: { ...DIM, flicker: 0.5 }, plan: { settle: 6 } });
  const tips = r.lives.map((l) => l.tip);
  let changes = 0;
  for (let i = 1; i < tips.length; i++) if (tips[i] !== tips[i - 1]) changes++;
  assert.ok(changes <= tips.length / 10, `${changes} changes in ${tips.length} frames`);
  assert.ok(r.trace.some((x) => x.gateWhy !== undefined && 'vis' in x && 'drift' in x && 'steadyMs' in x && 'posture' in x));
  assert.ok(r.lives.some((l) => 'gate_reason' in l.debug && 'gate_light' in l.debug && 'arm_vis' in l.debug && 'overhead' in l.debug && 'steady_ms' in l.debug));
});

// ---------- manual arm ----------

test('manual arm: offered after ~5 s not armed; pressing it starts counting when the posture check keeps failing', () => {
  // A phone lying on its side (rolled 80°) behind the user, the face and the legs lost in the dark: nothing tells the
  // posture check which way is up, so it never sees "arms up", although the hang and the pulls are seen fine.
  const cam = { ...CAMS.back.pullup, roll: 80 };
  const silhouette = (fs: Frame[]) => fs.map((f) => ({ ...f, j: Object.fromEntries(Object.entries(f.j).filter(([k]) => !/hip|knee|ankle|nose|eye|ear/.test(k))) as Frame['j'] }));
  const go = (press?: number) => {
    const frames = silhouette(cameraSet('pullup', FOUR, { cam, seed: 1 }, { settle: 7 }));
    const s = createSession(pullup, cam.aspect ?? 9 / 16, { support: true, anyAngle: true });
    const lives: Live[] = [];
    let pressed = false;
    for (const f of frames) {
      if (press !== undefined && !pressed && f.t >= press * 1000) { s.armNow(); pressed = true; }
      lives.push(s.push(f));
    }
    return { reps: s.finish().reps, lives, frames, trace: s.trace ?? [] };
  };
  const without = go();
  assert.equal(without.reps.length, 0, 'not armed without the press');
  const at = without.lives.findIndex((l) => l.manualArm);
  assert.ok(at >= 0, 'button offered');
  assert.ok(without.frames[at].t - without.frames[0].t >= SUPPORT.TRACK.MANUAL_AFTER_MS, 'not before MANUAL_AFTER_MS');
  assert.ok(without.lives.slice(at - 30, at).some((l) => l.tip === GATE_TIPS.armsPullup), 'the reason said arms');
  const pressed = go(6);
  assert.equal(counted(pressed), 4, showReps(pressed.reps));
  assert.equal(pressed.reps.length, 4);
  assert.ok(pressed.trace.some((x) => x.manual));
});

test('manual arm: pressed while someone walks about = 0 attempts (walking checks stay on)', () => {
  for (const kind of ['pullup', 'dip'] as const) {
    const r = run(kind, 'front', [], { plan: { walk: 6, stand: 1, settle: 0.3 }, press: 0.5 });
    assert.equal(r.reps.length, 0, `${kind}: ${showReps(r.reps)}`);
  }
});

test('manual arm: pressed, then a passer walks in front = 0 phantom attempts; the press does not outlive the session', () => {
  for (const kind of ['pullup', 'dip'] as const) {
    for (const passer of [{ at: 2, dur: 1.5, dist: 0.6 }, { at: 2, dur: 2, dist: 0.6, slide: 0.5 }, { at: 2, dur: 1.5, dist: 0.6, armsUp: true }]) {
      const r = run(kind, 'front', [], { plan: { settle: 6, passer }, press: 1.2 });
      assert.equal(r.reps.length, 0, `${kind} ${JSON.stringify(passer)}: ${showReps(r.reps)}`);
    }
  }
});

// ---------- the phantom guarantees under relaxed thresholds ----------

const NOTHING: [string, Plan][] = [
  ['walking about in front of the phone', { walk: 5 }],
  ['tiny wobble at the start position', { settle: 6, wobble: 6 }],
  ['getting on and off the bar', { stand: 3, settle: 0.3 }],
  ['someone walks past', { settle: 6, passer: { at: 1, dur: 1.5, dist: 0.6 } }],
];
for (const kind of ['pullup', 'dip'] as const) {
  test(`${kind}: backlit (relaxed, flickering) and no reps = 0 attempts: walking, wobble, getting on, a passer`, () => {
    for (const cam of ['back', 'front', 'floor'] as const) {
      for (const [what, plan] of NOTHING) {
        const r = run(kind, cam, [], { dim: DIM, plan, light: { backlit: true, dark: false } });
        assert.equal(r.reps.length, 0, `${cam}, ${what}: ${showReps(r.reps)}`);
      }
    }
  });
}

// ---------- the view label ----------

test('view: seen from the back = "back" (no face, shoulders wide); front = "front"; side = "side"', () => {
  const at = (r: ReturnType<typeof run>) => r.lives.slice(Math.floor(r.lives.length * 0.4), Math.floor(r.lives.length * 0.6)).map((l) => l.view);
  assert.ok(at(run('pullup', 'back', FOUR)).every((v) => v === 'back'));
  assert.ok(at(run('pullup', 'front', FOUR)).every((v) => v === 'front'));
  assert.ok(at(run('pullup', 'side', FOUR)).every((v) => v === 'side'));
});

test('view: counting does not depend on left / right (labels swapped, as a model may do from the back) = still 4', () => {
  const swap = (fs: Frame[]) => fs.map((f) => ({
    ...f,
    j: Object.fromEntries(Object.entries(f.j).map(([k, v]) => [k.startsWith('left_') ? k.replace('left_', 'right_') : k.replace('right_', 'left_'), v])) as Frame['j'],
    w: f.w ? Object.fromEntries(Object.entries(f.w).map(([k, v]) => [k.startsWith('left_') ? k.replace('left_', 'right_') : k.replace('right_', 'left_'), v])) as Frame['w'] : undefined,
  }));
  for (const kind of ['pullup', 'dip'] as const) {
    const r = run(kind, 'back', FOUR, { frames: swap });
    assert.equal(counted(r), 4, `${kind}: ${showReps(r.reps)}`);
  }
});
