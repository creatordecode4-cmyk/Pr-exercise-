// Setup checks, anti-cheat, live session, recordings, and config sanity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  checkSetup, setupPassed, createSession, summarize, createIntegrity, identicalTiming, timingSpread,
  serializeRecording, parseRecording, compactFrame, EXERCISES, REFEREES, INTEGRITY_REASONS, FACING_WARNING,
  fromFlat, coverProject, pushup, squat, type Frame, type Joint, type Landmark,
} from '../index.ts';
import { pushupSet } from './fixtures/generate.ts';
import { ASPECT, place } from './place.ts';

const dir = new URL('./fixtures/', import.meta.url);
const load = (name: string) => parseRecording(readFileSync(new URL(`${name}.json`, dir), 'utf8')).frames;

const edit = (frames: Frame[], from: number, to: number, fn: (f: Frame) => Frame) =>
  frames.map((f, i) => (i >= from && i < to ? fn(f) : f));
const mapJoints = (f: Frame, fn: (l: Landmark, k: Joint) => Landmark): Frame =>
  ({ t: f.t, j: Object.fromEntries(Object.entries(f.j).map(([k, l]) => [k, fn(l, k as Joint)])) });
const run = (ex = pushup, frames: Frame[]) => {
  const s = createSession(ex, ASPECT);
  const lives = frames.map((f) => s.push(f));
  return { lives, result: s.finish() };
};
const okIds = (checks: ReturnType<typeof checkSetup>) => checks.filter((c) => c.ok).map((c) => c.id);

// ---------- setup check ----------

const standing = place(load('squat_clean')).slice(0, 20); // first second: standing still, side-on

test('setup: side-on, still, fully in frame -> all pass', () => {
  const checks = checkSetup(squat, standing, { aspect: ASPECT, phoneMotion: 0.05 });
  assert.ok(setupPassed(checks), JSON.stringify(checks));
});

test('setup: not enough camera time yet -> blocked, says step in', () => {
  const checks = checkSetup(squat, standing.slice(0, 3), { aspect: ASPECT, phoneMotion: 0 });
  assert.equal(setupPassed(checks), false);
  assert.equal(checks.find((c) => c.id === 'body')!.fix, 'Step into the frame');
});

test('setup: head cut off -> body fails with a plain fix, rest still pass', () => {
  const up = place(load('squat_clean'), 0, -0.2).slice(0, 20);
  const checks = checkSetup(squat, up, { aspect: ASPECT, phoneMotion: 0 });
  const body = checks.find((c) => c.id === 'body')!;
  assert.equal(body.ok, false);
  assert.match(body.fix!, /head is cut off/);
  assert.equal(checks.find((c) => c.id === 'side')!.ok, true);
});

test('setup: facing the camera -> side check fails', () => {
  const facing = standing.map((f) => ({ t: f.t, j: { ...f.j,
    right_shoulder: [f.j.left_shoulder![0] + 0.25, f.j.left_shoulder![1], 0, 0.97] as Landmark } }));
  const side = checkSetup(squat, facing, { aspect: ASPECT, phoneMotion: 0 }).find((c) => c.id === 'side')!;
  assert.equal(side.ok, false);
  assert.match(side.fix!, /Turn sideways/);
});

test('setup: dim (lower confidence) -> light fails, per-joint confidence still passes', () => {
  const dim = standing.map((f) => mapJoints(f, (l) => [l[0], l[1], l[2], l[3] * 0.75]));
  assert.deepEqual(okIds(checkSetup(squat, dim, { aspect: ASPECT, phoneMotion: 0 })), ['body', 'side', 'distance', 'confidence', 'steady']);
});

test('setup: standing far away (small in the picture) -> distance fails and says move closer', () => {
  const far = standing.map((f) => mapJoints(f, (l) => [0.8 + (l[0] - 0.8) * 0.4, 0.5 + (l[1] - 0.5) * 0.4, l[2], l[3]]));
  const checks = checkSetup(squat, far, { aspect: ASPECT, phoneMotion: 0 });
  const d = checks.find((c) => c.id === 'distance')!;
  assert.equal(d.ok, false);
  assert.match(d.fix!, /Move closer/);
  assert.equal(checks.find((c) => c.id === 'body')!.ok, true);
});

test('setup: one joint unclear -> confidence fails and names it', () => {
  const blurry = standing.map((f) => mapJoints(f, (l, k) => (k === 'left_ankle' ? [l[0], l[1], l[2], 0.55] : l)));
  const c = checkSetup(squat, blurry, { aspect: ASPECT, phoneMotion: 0 }).find((x) => x.id === 'confidence')!;
  assert.equal(c.ok, false);
  assert.match(c.fix!, /ankle/);
});

test('setup: phone moving fails; no sensor falls back to landmark drift', () => {
  const steady = (m: number | null, f = standing) => checkSetup(squat, f, { aspect: ASPECT, phoneMotion: m }).find((c) => c.id === 'steady')!.ok;
  assert.equal(steady(1.2), false);
  assert.equal(steady(null), true);
  const drifting = standing.map((f, i) => mapJoints(f, (l) => [l[0] + i * 0.01, l[1], l[2], l[3]]));
  assert.equal(steady(null, drifting), false);
});

// ---------- anti-cheat ----------

test('anti-cheat: body leaves the frame mid-rep -> that rep is flagged, others count', () => {
  const frames = place(load('pushup_clean'));
  // frames 60-80 are inside rep 2 (1 s top hold + 2 s per rep at 20 fps)
  const gone = edit(frames, 60, 80, (f) => ({ t: f.t, j: {} }));
  const { result } = run(pushup, gone);
  assert.equal(result.flags.out_of_frame, 1);
  const flagged = result.reps.filter((r) => !r.valid);
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].reason, INTEGRITY_REASONS.out_of_frame);
});

test('anti-cheat: a short dropout (under 0.5 s) is noise, not a flag', () => {
  const frames = place(load('pushup_clean'));
  const { result } = run(pushup, edit(frames, 60, 66, (f) => ({ t: f.t, j: {} })));
  assert.equal(result.flags.out_of_frame, 0);
  assert.ok(result.reps.every((r) => r.valid));
});

test('anti-cheat: very low confidence for a second is flagged', () => {
  const frames = place(load('pushup_clean'));
  const { result } = run(pushup, edit(frames, 60, 85, (f) => mapJoints(f, (l) => [l[0], l[1], l[2], 0.2])));
  assert.equal(result.flags.low_confidence, 1);
  assert.equal(result.flags.out_of_frame, 0);
});

test('anti-cheat: the whole pose teleporting is a jump; normal motion is not', () => {
  const frames = place(load('pushup_clean'));
  assert.equal(run(pushup, frames).result.flags.pose_jump, 0);
  const cut = edit(frames, 100, frames.length, (f) => mapJoints(f, (l) => [l[0], l[1] + 0.2, l[2], l[3]]));
  assert.equal(run(pushup, cut).result.flags.pose_jump, 1);
});

test('anti-cheat: machine-identical rep timing is flagged; human variation is not', () => {
  // The synthetic generator makes every rep exactly 1.6 s: exactly what a looped video looks like.
  const robot = run(pushup, place(load('pushup_clean'))).result;
  assert.equal(robot.flags.identical_timing, true);
  assert.equal(robot.warning, INTEGRITY_REASONS.identical_timing);

  const human = pushupSet([1.5, 1.8, 1.6, 2.0, 1.4, 1.7].map((seconds) => ({ bottom: 85, seconds })));
  const r = run(pushup, place(human)).result;
  assert.equal(r.reps.length, 6);
  assert.equal(r.flags.identical_timing, false);

  assert.equal(identicalTiming([1600, 1600, 1600, 1600]), false, 'too few reps to judge');
  assert.ok(Math.abs(timingSpread([1000, 3000]) - 0.5) < 1e-9);
});

test('anti-cheat: problems between reps do not taint the next rep', () => {
  const frames = place(load('pushup_clean'));
  // frames 0-19 = 1 s standing hold at the top before rep 1
  const { result } = run(pushup, edit(frames, 0, 15, (f) => ({ t: f.t, j: {} })));
  assert.equal(result.flags.out_of_frame, 1);
  assert.ok(result.reps.every((r) => r.valid), 'flag is stored, but no rep was in progress');
});

test('integrity: flags are a copy (callers cannot change them)', () => {
  const i = createIntegrity(pushup, ASPECT);
  i.flags.pose_jump = 99;
  assert.equal(i.flags.pose_jump, 0);
});

// ---------- live session ----------

test('live: counter, form %, sag banner with red hips, and summary with fixes', () => {
  const { lives, result } = run(pushup, place(load('pushup_sagging_hips')));
  const end = lives.at(-1)!;
  assert.equal(end.count, 5);
  assert.equal(end.valid, 2);
  assert.ok(end.formPct! > 0 && end.formPct! < 100);
  const sagging = lives.find((l) => l.banner === pushup.faults[1].message);
  assert.ok(sagging, 'sag shown live');
  assert.ok(sagging.badParts.includes('hip'));

  const s = summarize(result);
  assert.equal(s.valid, 2);
  assert.deepEqual(s.flagged.map((f) => f.rep), [1, 2, 3]);
  assert.equal(s.flagged[0].what, 'Hips sagging');
  assert.match(s.flagged[0].fix!, /squeeze your glutes/);
});

test('live: facing the camera shows one fading "turn sideways" hint, never a banner, and counts nothing', () => {
  const frames = place(load('pushup_clean')).map((f) => ({ t: f.t, j: { ...f.j,
    right_shoulder: [f.j.left_shoulder![0], f.j.left_shoulder![1] + 0.3, 0, 0.97] as Landmark } }));
  const { lives, result } = run(pushup, frames);
  assert.ok(lives.some((l) => l.sideHint === FACING_WARNING), 'hint shown');
  assert.equal(lives.at(-1)!.sideHint, null, 'faded by the end of the set');
  assert.ok(lives.every((l) => l.banner !== FACING_WARNING), 'never the red banner');
  assert.equal(lives.at(-1)!.facingCamera, true);
  assert.equal(lives.at(-1)!.countingPaused, true);
  assert.equal(result.reps.length, 0);
});

test('live: clean set -> no banner at the end, 100% valid', () => {
  const { lives } = run(pushup, place(load('pushup_clean')));
  assert.equal(lives.at(-1)!.banner, null);
  assert.equal(lives.at(-1)!.valid, 10);
});

// ---------- recordings ----------

test('recording: round trip, compact, and every fixture parses', () => {
  const frames = place(load('pushup_clean')).slice(0, 5);
  const text = serializeRecording({ synthetic: false, fps: 30, exercise: 'pushup', aspect: ASPECT, frames });
  const back = parseRecording(text);
  assert.equal(back.exercise, 'pushup');
  assert.deepEqual(back.frames, frames.map(compactFrame));
  assert.equal(text.split('\n').length, frames.length + 3, 'one frame per line');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    assert.doesNotThrow(() => parseRecording(readFileSync(new URL(f, dir), 'utf8')), f);
  }
});

test('recording: rejects bad files with a reason', () => {
  const bad = (o: unknown) => () => parseRecording(JSON.stringify(o));
  assert.throws(bad({ synthetic: false, fps: 30, frames: [] }), /no frames/);
  assert.throws(bad({ synthetic: false, fps: 30, frames: [{ t: 5, j: {} }, { t: 1, j: {} }] }), /going back/);
  assert.throws(bad({ synthetic: false, fps: 30, frames: [{ t: 0, j: { elbow: [0, 0, 0, 1] } }] }), /unknown joint/);
  assert.throws(bad({ synthetic: false, fps: 30, frames: [{ t: 0, j: { nose: [0, 0, 1] } }] }), /x, y, z, visibility/);
});

// ---------- config sanity (catches typos in UNTUNED configs) ----------

test('every exercise config is internally consistent', () => {
  for (const ex of Object.values(REFEREES)) {
    assert.ok(ex.name && ex.camera.length > 10, ex.id);
    if (ex.kind === 'reps') {
      const p = ex.primary;
      assert.ok(p.bottom < p.start && p.start < p.top && p.hysteresis > 0, `${ex.id} primary order`);
      assert.ok(p.start - p.bottom > p.hysteresis, `${ex.id} room for hysteresis`);
      assert.match(p.lockoutMessage, /\w: \w/, `${ex.id} lockout message "what: fix"`);
    } else assert.ok(ex.secondsPerRep > 0);
    const ids = new Set<string>();
    for (const f of ex.faults) {
      assert.ok(!ids.has(f.id), `${ex.id}.${f.id} unique`);
      ids.add(f.id);
      assert.ok(f.bad === 'above' ? f.fail > f.warn : f.fail < f.warn, `${ex.id}.${f.id} warn before fail`);
      assert.match(f.message, /\w: \w/, `${ex.id}.${f.id} message "what: fix"`);
      assert.ok(f.parts.length > 0, `${ex.id}.${f.id} parts`);
    }
  }
  assert.deepEqual(Object.values(EXERCISES).filter((e) => e.tuning === 'untuned').map((e) => e.id).sort(),
    ['diamond_pushup', 'pullup', 'reverse_lunge']);
});

// ---------- camera adapter ----------

test('fromFlat: camelCase names -> referee joints, x scaled by aspect, junk dropped', () => {
  const names = ['nose', 'leftEye', 'leftShoulder', 'leftFootIndex', 'rightHeel'];
  const flat = new Float32Array([
    0.5, 0.1, 0, 0.9, // nose
    0.5, 0.1, 0, 0.9, // leftEye: not used by the referee
    0.25, 0.3, -0.1, 0.8, // leftShoulder
    0.5, 0.9, 0, 0.7, // leftFootIndex
    NaN, 0.9, 0, 0.7, // rightHeel: no answer
  ]);
  const f = fromFlat(flat, names, 0.75, 1234);
  assert.equal(f.t, 1234);
  assert.deepEqual(Object.keys(f.j).sort(), ['left_foot_index', 'left_shoulder', 'nose']);
  assert.ok(Math.abs(f.j.left_shoulder![0] - 0.1875) < 1e-6);
  assert.ok(Math.abs(f.j.left_shoulder![3] - 0.8) < 1e-6);
  assert.deepEqual(fromFlat(flat.slice(0, 6), names, 1, 0).j, { nose: [0.5, 0.1, 0, 0.9].map(Math.fround) }, 'short buffer: no read past the end');
});

test('coverProject: preview fills the view, overflow cropped, front camera mirrored', () => {
  // 3:4 image in a taller 9:19.5 view: height fills, sides are cropped
  const p = coverProject(0.75, 360, 780, false);
  const [cx, cy] = p(0.375, 0.5); // image centre
  assert.ok(Math.abs(cx - 180) < 1e-9 && Math.abs(cy - 390) < 1e-9);
  assert.ok(Math.abs(p(0, 0)[0] - (360 - 780 * 0.75) / 2) < 1e-9, 'left edge is off-screen');
  assert.ok(Math.abs(coverProject(0.75, 360, 780, true)(0, 0)[0] - (360 + 780 * 0.75) / 2) < 1e-9, 'mirrored');
  // tall image in a wide view: width fills, top and bottom are cropped
  const q = coverProject(0.5, 400, 300, false);
  assert.deepEqual(q(0, 0), [0, (300 - 800) / 2]);
});

test('session: every rep carries its time since the set started, rising', () => {
  const frames = place(pushupSet([1.5, 1.8, 1.6].map((seconds) => ({ bottom: 85, seconds }))));
  const shifted = frames.map((f) => ({ ...f, t: f.t + 50_000 })); // camera clock started long before the set
  const reps = run(pushup, shifted).result.reps;
  assert.equal(reps.length, 3);
  const at = reps.map((r) => r.at_ms!);
  assert.ok(at[0] > 0 && at[0] < 5000, `first rep ${at[0]} ms after the first frame, not camera time`);
  assert.ok(at[1] > at[0] && at[2] > at[1], 'rising');
});
