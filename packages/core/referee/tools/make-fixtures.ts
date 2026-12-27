// npm run referee:eval reads docs/referee-fixtures. This writes the SYNTHETIC push-up clips there (and their labels).
// Regenerate: node --experimental-strip-types --no-warnings packages/core/referee/tools/make-fixtures.ts
// Real clips are added by hand (see docs/referee-fixtures/README.md); this never touches files whose name does not
// start with "syn_", and keeps their labels.
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { LOG_FORMAT, serializeLog, type ClipLabel } from '../harness.ts';
import { ASPECT, atBottom, FPS, FRONT_CAMS, frontMove, frontSet, holdTop, PHONE_CAMS, set } from '../tests/pushup-synth.ts';
import { scenario } from '../tests/rep-synth.ts';
import { dropout } from '../stress.ts';
import type { Frame } from '../types.ts';

const dir = new URL('../../../../docs/referee-fixtures/', import.meta.url);

/** `bot`: judged by the front-view counter of BOT push-up matches (header view 'front'). */
type Clip = { name: string; label: ClipLabel; frames: Frame[]; bot?: true; aspect?: number; fps?: number };
/** A phone in front of the head: legs not seen, or guessed (unsure) in a wrong place. */
const LOWER = /hip|knee|ankle|heel|foot/;
const GUESS = { part: LOWER, sure: 0.6, by: [0.05, -0.12] as [number, number] };
const slow = (n: number, frames: Frame[]) => frames.filter((_, i) => i % n === 0);
const turned = () => true;
/** Clips one after the other (each starts 1.5 s at the top), times continuing. */
const then = (...parts: Frame[][]): Frame[] => {
  const out: Frame[] = [];
  for (const p of parts) {
    const t0 = out.length ? out[out.length - 1].t + 1000 / FPS : 0;
    for (const f of p) out.push({ ...f, t: Math.round(t0 + f.t) });
  }
  return out;
};
const clips: Clip[] = [
  { name: 'full_5', label: { count: 5, type: 'full', note: 'clean side-on reps, 1.6 s each' }, frames: set(5) },
  { name: 'full_8_seed7', label: { count: 8, type: 'full', note: 'clean, other noise' }, frames: set(8, undefined, { seed: 7 }) },
  { name: 'full_slow', label: { count: 4, type: 'full', note: '2.6 s reps, 1 s rest' }, frames: set(4, undefined, {}, { secs: 2.6, rest: 1 }) },
  { name: 'full_quick', label: { count: 6, type: 'full', note: 'legal but quick: 1.0 s reps, 0.2 s rest (over 800 ms)' }, frames: set(6, undefined, {}, { secs: 1.0, rest: 0.2 }) },
  { name: 'full_quick_09', label: { count: 6, type: 'full', note: 'legal and quick: 0.9 s reps back to back (900 ms)' }, frames: set(6, undefined, { seed: 11 }, { secs: 0.9, rest: 0 }) },
  { name: 'full_quick_12', label: { count: 5, type: 'full', note: 'legal: 1.2 s reps back to back' }, frames: set(5, undefined, { seed: 12 }, { secs: 1.2, rest: 0 }) },
  { name: 'full_after_bounce', label: { count: 3, type: 'full', note: 'one 0.6 s bounce first (not a rep), then 3 clean reps' }, frames: then(set(1, undefined, { seed: 13 }, { secs: 0.6, rest: 0.6 }), set(3, undefined, { seed: 14 })) },
  { name: 'full_legs_hidden', label: { count: 3, type: 'full', note: 'feet out of view: counted as approximate' }, frames: set(3, undefined, { hide: /ankle|heel|foot/ }) },
  { name: 'full_mixed_knee', label: { count: 2, type: 'full', note: 'full, knee, full, knee' }, frames: set(4, (k) => ({ legs: k % 2 ? 'knees' : 'straight' })) },
  { name: 'knee_4', label: { count: 0, type: 'knee', note: 'shins on the floor' }, frames: set(4, () => ({ legs: 'knees' })) },
  { name: 'knee_feet_up_4', label: { count: 0, type: 'knee', note: 'on the knees, feet up' }, frames: set(4, () => ({ legs: 'knees_feet_up' })) },
  { name: 'half_5', label: { count: 0, type: 'half', note: 'elbows only to 130 degrees' }, frames: set(5, undefined, {}, { bottom: 130 }) },
  { name: 'sag_3', label: { count: 0, type: 'sag', note: 'hips 20 cm below the line' }, frames: set(3, () => ({ sag: 0.2 })) },
  { name: 'pike_3', label: { count: 0, type: 'pike', note: 'hips 20 cm above the line' }, frames: set(3, () => ({ pike: 0.2 })) },
  { name: 'bounce_6', label: { count: 0, type: 'bounce', note: 'full depth in 0.6 s, no rest (under 800 ms)' }, frames: set(6, undefined, {}, { secs: 0.6, rest: 0 }) },
  { name: 'bounce_first_only', label: { count: 0, type: 'bounce', note: 'a single 0.6 s bounce: the first rep of a set, nothing before it' }, frames: set(1, undefined, { seed: 15 }, { secs: 0.6, rest: 1 }) },
  { name: 'facing_4', label: { count: 0, type: 'facing', note: 'turned towards the camera the whole set' }, frames: set(4, undefined, { turned }) },
  { name: 'facing_4_drop10', label: { count: 0, type: 'facing', note: 'turned towards the camera, 10% of landmarks missing' }, frames: dropout(set(4, undefined, { turned, seed: 16 }), 0.1, 1) },
  { name: 'facing_4_drop20', label: { count: 0, type: 'facing', note: 'turned towards the camera, 20% of landmarks missing' }, frames: dropout(set(4, undefined, { turned, seed: 17 }), 0.2, 2) },
  // From the front (phone on the floor in front of the head): knees down, knees hidden, and straight legs. None counts.
  { name: 'front_knee_low', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, phone 0.1 m high' }, frames: frontSet(3, () => ({ legs: 'knees' }), { height: 0.1, seed: 41 }) },
  { name: 'front_knee_mid', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, phone 0.3 m high' }, frames: frontSet(3, () => ({ legs: 'knees' }), { seed: 42 }) },
  { name: 'front_knee_high', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, phone 1 m high' }, frames: frontSet(3, () => ({ legs: 'knees' }), { height: 1, seed: 43 }) },
  { name: 'front_knee_near', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, 1.2 m away' }, frames: frontSet(3, () => ({ legs: 'knees' }), { dist: 1.2, seed: 44 }) },
  { name: 'front_knee_far', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, 3 m away' }, frames: frontSet(3, () => ({ legs: 'knees' }), { dist: 3, seed: 45 }) },
  { name: 'front_knee_feet_up', label: { count: 0, type: 'knee', note: 'front view, on the knees, feet up' }, frames: frontSet(3, () => ({ legs: 'knees_feet_up' }), { seed: 46 }) },
  { name: 'front_knee_drop15', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, 15% of landmarks missing' }, frames: dropout(frontSet(3, () => ({ legs: 'knees' }), { seed: 47 }), 0.15, 3) },
  { name: 'front_legs_hidden', label: { count: 0, type: 'facing', note: 'front view, knees and feet not in the picture' }, frames: frontSet(3, () => ({ legs: 'knees' }), { hide: /knee|ankle|heel|foot/, seed: 48 }) },
  { name: 'front_hips_hidden', label: { count: 0, type: 'facing', note: 'front view, hips and legs hidden behind the body' }, frames: frontSet(3, undefined, { hide: /hip|knee|ankle|heel|foot/, seed: 49 }) },
  { name: 'front_straight', label: { count: 0, type: 'facing', note: 'front view, straight legs: not counted from the front' }, frames: frontSet(3, undefined, { seed: 50 }) },
  { name: 'front_half', label: { count: 0, type: 'half', note: 'front view, elbows only to 130 degrees' }, frames: frontSet(3, undefined, { seed: 51 }, { bottom: 130 }) },
  { name: 'front_bounce', label: { count: 0, type: 'bounce', note: 'front view, 0.6 s bounces' }, frames: frontSet(3, undefined, { seed: 52 }, { secs: 0.6, rest: 0 }) },
  { name: 'idle_hold_10s', label: { count: 0, type: 'idle', note: 'in position at the top, small wobble' }, frames: holdTop(10) },
  { name: 'idle_walk', label: { count: 0, type: 'idle', note: 'someone walking past the phone' }, frames: scenario('push', [{ walk: 6 }]) },
  { name: 'idle_get_in', label: { count: 0, type: 'idle', note: 'getting down into position, then holding' }, frames: scenario('push', [{ getIn: 2 }, { hold: 4 }]) },
  // The same view, judged by the BOT-match counter (front-count.ts): full reps count, nothing else does.
  ...([
    { name: 'bot_full_mid', label: { count: 5, type: 'full', note: 'front view, clean reps, phone 0.6 m high' }, frames: frontSet(5, undefined, { ...FRONT_CAMS[6], seed: 61 }) },
    { name: 'bot_full_near', label: { count: 5, type: 'full', note: 'front view, 1.2 m away' }, frames: frontSet(5, undefined, { ...FRONT_CAMS[1], seed: 62 }) },
    { name: 'bot_full_far_drop10', label: { count: 4, type: 'full', note: 'front view, 3 m away, 10% of landmarks missing' }, frames: dropout(frontSet(4, undefined, { ...FRONT_CAMS[10], seed: 63 }), 0.1, 4) },
    { name: 'bot_full_mixed', label: { count: 2, type: 'full', note: 'front view: full, knee, full, knee' }, frames: frontSet(4, (k) => ({ legs: k % 2 ? 'knees' : 'straight' }), { seed: 64 }) },
    { name: 'bot_knee', label: { count: 0, type: 'knee', note: 'front view, shins on the floor' }, frames: frontSet(3, () => ({ legs: 'knees' }), { seed: 65 }) },
    { name: 'bot_knee_high', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, phone 1 m high' }, frames: frontSet(3, () => ({ legs: 'knees' }), { ...FRONT_CAMS[7], seed: 66 }) },
    { name: 'bot_knee_feet_up', label: { count: 0, type: 'knee', note: 'front view, on the knees, feet up' }, frames: frontSet(3, () => ({ legs: 'knees_feet_up' }), { seed: 67 }) },
    { name: 'bot_half_130', label: { count: 0, type: 'half', note: 'front view, elbows only to 130 degrees' }, frames: frontSet(4, undefined, { seed: 68 }, { bottom: 130 }) },
    { name: 'bot_half_110', label: { count: 0, type: 'half', note: 'front view, elbows only to 110 degrees' }, frames: frontSet(4, undefined, { ...FRONT_CAMS[6], seed: 69 }, { bottom: 110 }) },
    { name: 'bot_bounce', label: { count: 0, type: 'bounce', note: 'front view, 0.6 s bounces, no rest' }, frames: frontSet(5, undefined, { seed: 70 }, { secs: 0.6, rest: 0 }) },
    { name: 'bot_bounce_07', label: { count: 0, type: 'bounce', note: 'front view, 0.7 s bounces with a rest' }, frames: frontSet(4, undefined, { seed: 71 }, { secs: 0.7, rest: 0.6 }) },
    { name: 'bot_full_low_hips', label: { count: 3, type: 'full', note: 'front view, hips 20 cm below the line: counted in BOT practice only' }, frames: frontSet(3, () => ({ sag: 0.2 }), { seed: 72 }) },
    { name: 'bot_folded', label: { count: 0, type: 'pike', note: 'front view, folded at the hips (45 cm above the line)' }, frames: frontSet(3, () => ({ pike: 0.45 }), { seed: 72 }) },
    { name: 'bot_full_bad_bottom', label: { count: 4, type: 'full', note: 'front view, upright phone, 10 fps: at the bottom the hands jump about and the hips look like sitting' }, frames: atBottom(slow(3, frontSet(4, undefined, { ...PHONE_CAMS[1], seed: 101 })), 'wrists noisy', 'hips read like sitting'), aspect: PHONE_CAMS[0].aspect, fps: FPS / 3 },
    { name: 'bot_full_hands_lost', label: { count: 4, type: 'full', note: 'front view, hands out of the picture at the bottom' }, frames: atBottom(frontSet(4, undefined, { ...PHONE_CAMS[4], hide: LOWER, seed: 102 }), 'wrists out of the picture'), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_half_bad_bottom', label: { count: 0, type: 'half', note: 'front view, elbows only to 115 degrees, hands jump about at the bottom' }, frames: atBottom(frontSet(4, undefined, { ...PHONE_CAMS[1], seed: 103 }, { bottom: 115 }), 'wrists noisy'), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_bounce_bad_bottom', label: { count: 0, type: 'bounce', note: 'front view, 0.6 s bounces, hands lost at the bottom' }, frames: atBottom(frontSet(5, undefined, { ...PHONE_CAMS[1], seed: 104 }, { secs: 0.6, rest: 0.3 }), 'wrists lost'), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_no_legs_nod', label: { count: 0, type: 'idle', note: 'front view, holding the top and nodding' }, frames: frontMove('nodding', { ...PHONE_CAMS[1], hide: LOWER, seed: 105 }, 8), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_no_legs_squats', label: { count: 0, type: 'idle', note: 'front view, gets up from the push-up and squats, legs not seen' }, frames: frontMove('squats', { ...FRONT_CAMS[5], hide: LOWER, seed: 106 }, 9) },
    { name: 'bot_legs_hidden', label: { count: 3, type: 'full', note: 'front view, knees and feet not seen: counted, "Legs not checked"' }, frames: frontSet(3, undefined, { hide: /knee|ankle|heel|foot/, seed: 73 }) },
    { name: 'bot_side_on', label: { count: 0, type: 'facing', note: 'full reps, but side-on: a BOT match counts from the front only' }, frames: set(3, undefined, { seed: 74 }) },
    { name: 'bot_idle_wobble', label: { count: 0, type: 'idle', note: 'front view, holding the top, wobbling' }, frames: frontMove('wobble', { seed: 75 }, 10) },
    { name: 'bot_idle_get_up', label: { count: 0, type: 'idle', note: 'front view, standing up and getting down again' }, frames: frontMove('down and up again', { ...FRONT_CAMS[10], seed: 76 }) },
    { name: 'bot_idle_crouch', label: { count: 0, type: 'idle', note: 'front view, plank to crouch and back' }, frames: frontMove('crouch to plank', { ...FRONT_CAMS[3], seed: 77 }) },
    { name: 'bot_full_close_no_legs', label: { count: 4, type: 'full', note: 'front view, upright phone 1 m away, hips and legs not seen' }, frames: frontSet(4, undefined, { ...PHONE_CAMS[4], hide: LOWER, seed: 81 }), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_full_guessed_legs', label: { count: 4, type: 'full', note: 'front view, legs guessed in a wrong place, unsure (0.6)' }, frames: frontSet(4, undefined, { ...PHONE_CAMS[1], guess: GUESS, seed: 82 }), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_full_10fps', label: { count: 4, type: 'full', note: 'front view, legs not seen, 10 frames a second' }, frames: slow(3, frontSet(4, undefined, { hide: LOWER, seed: 83 })), fps: 10 },
    { name: 'bot_no_legs_half', label: { count: 0, type: 'half', note: 'front view, legs not seen, elbows only to 115 degrees' }, frames: frontSet(4, undefined, { ...PHONE_CAMS[4], hide: LOWER, seed: 84 }, { bottom: 115 }), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_no_legs_half_10fps', label: { count: 0, type: 'half', note: 'front view, legs not seen, elbows only to 120 degrees, 10 frames a second' }, frames: slow(3, frontSet(4, undefined, { hide: LOWER, seed: 85 }, { bottom: 120 })), fps: 10 },
    { name: 'bot_no_legs_bounce', label: { count: 0, type: 'bounce', note: 'front view, legs not seen, 0.6 s bounces, no rest' }, frames: frontSet(5, undefined, { ...PHONE_CAMS[1], hide: LOWER, seed: 86 }, { secs: 0.6, rest: 0 }), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_no_legs_bounce_10fps', label: { count: 0, type: 'bounce', note: 'front view, legs not seen, 0.7 s bounces, 10 frames a second' }, frames: slow(3, frontSet(5, undefined, { hide: LOWER, seed: 87 }, { secs: 0.7, rest: 0.4 })), fps: 10 },
    { name: 'bot_knee_no_feet', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, knees seen, feet hidden behind them' }, frames: frontSet(3, () => ({ legs: 'knees' }), { hide: /ankle|heel|foot/, seed: 88 }) },
    { name: 'bot_knee_close', label: { count: 0, type: 'knee', note: 'front view, shins on the floor, upright phone 1 m away' }, frames: frontSet(3, () => ({ legs: 'knees' }), { ...PHONE_CAMS[4], seed: 89 }), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_no_legs_stand', label: { count: 0, type: 'idle', note: 'front view, standing, arms hanging, bouncing, legs not seen' }, frames: frontMove('standing, arms hanging, bouncing', { ...PHONE_CAMS[0], hide: LOWER, seed: 90 }, 10, false), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_no_legs_sit', label: { count: 0, type: 'idle', note: 'front view, sitting, leaning forward and back, legs not seen' }, frames: frontMove('sitting, leaning forward and back', { ...PHONE_CAMS[4], hide: LOWER, seed: 91 }, 10, false), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_sit_dips', label: { count: 0, type: 'idle', note: 'front view, sitting, dips with the hands on the floor, hips seen' }, frames: frontMove('sitting, dips with the hands on the floor', { ...PHONE_CAMS[1], hide: /knee|ankle|heel|foot/, seed: 92 }, 10, false), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_no_legs_bent_over', label: { count: 0, type: 'idle', note: 'front view, standing bent over, hands on the knees, bending, legs not seen' }, frames: frontMove('hands on the knees, bending', { ...PHONE_CAMS[5], hide: LOWER, seed: 93 }, 10, false), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_no_legs_child_pose', label: { count: 0, type: 'idle', note: 'front view, sitting back on the heels and forward again, legs not seen' }, frames: frontMove('child pose', { hide: LOWER, seed: 94 }, 10) },
    { name: 'bot_no_legs_get_up', label: { count: 0, type: 'idle', note: 'front view, standing up and getting down again, unsure leg guesses' }, frames: frontMove('down and up again', { ...PHONE_CAMS[1], guess: GUESS, seed: 95 }), aspect: PHONE_CAMS[0].aspect },
    { name: 'bot_too_close', label: { count: 0, type: 'facing', note: 'front view, 0.55 m away: the arms leave the picture' }, frames: frontSet(3, undefined, { ...PHONE_CAMS[0], dist: 0.55, hide: LOWER, seed: 96 }), aspect: PHONE_CAMS[0].aspect },
  ] satisfies Clip[]).map((c): Clip => ({ ...c, bot: true })),
];

const labelsFile = new URL('labels.json', dir);
const old = existsSync(labelsFile) ? (JSON.parse(readFileSync(labelsFile, 'utf8')) as Record<string, unknown>) : {};
const labels: Record<string, unknown> = {
  _how: 'One entry per clip file (name without .jsonl): count = reps a person would count as legal, type = full | knee | half | sag | pike | bounce | facing | idle. A clip of any type other than full has count 0. Then run: npm run referee:eval',
};
for (const [k, v] of Object.entries(old)) if (!k.startsWith('_') && !k.startsWith('syn_')) labels[k] = v; // real clips stay
for (const f of readdirSync(dir)) if (f.startsWith('syn_') && f.endsWith('.jsonl')) rmSync(new URL(f, dir));
for (const c of clips) {
  const name = `syn_${c.name}`;
  writeFileSync(new URL(`${name}.jsonl`, dir), serializeLog({
    header: { format: LOG_FORMAT, exercise: 'pushup', aspect: Math.round((c.aspect ?? ASPECT) * 1e4) / 1e4, fps: c.fps ?? FPS, synthetic: true, ...(c.bot ? { view: 'front' as const } : {}), source: c.bot ? 'tests/pushup-synth.ts (stick body, front view, judged as a BOT match)' : c.name.startsWith('front_') ? 'tests/pushup-synth.ts frontSet (stick body, front view)' : 'tests/pushup-synth.ts or tests/rep-synth.ts (stick body, side view)' },
    frames: c.frames,
  }));
  labels[name] = c.label;
}
writeFileSync(labelsFile, JSON.stringify(labels, null, 2) + '\n');
console.log(`wrote ${clips.length} synthetic clips to docs/referee-fixtures`);
