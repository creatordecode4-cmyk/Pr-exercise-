// The referee test harness: landmark-log format (privacy checks), labels, the replay runner and the metrics.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { CLIP_TYPES, LOG_FORMAT, formatTable, gateFailures, parseLabels, parseLog, runLog, scoreClip, serializeLog,
  summarizeByType, summarizeClips, type ClipScore, type LandmarkLog } from '../harness.ts';
import { ASPECT, FPS, set } from './pushup-synth.ts';

const header = { format: LOG_FORMAT, exercise: 'pushup', aspect: ASPECT, fps: FPS, synthetic: true } as const;
const log = (frames = set(3)): LandmarkLog => ({ header: { ...header }, frames });

test('log: serialize then parse keeps the frames (rounded) and one line per frame', () => {
  const l = log();
  const text = serializeLog(l);
  assert.equal(text.trim().split('\n').length, l.frames.length + 1);
  const back = parseLog(text);
  assert.equal(back.header.exercise, 'pushup');
  assert.equal(back.frames.length, l.frames.length);
  const a = l.frames[10].j.left_elbow!, b = back.frames[10].j.left_elbow!;
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-4);
});

test('log: refuses names, ids, face points, world points and broken lines', () => {
  const frame = JSON.stringify({ t: 0, j: { left_elbow: [0.1, 0.2, 0, 0.9] } });
  const h = (extra: object) => JSON.stringify({ ...header, ...extra });
  assert.throws(() => parseLog(`${h({ name: 'Asha' })}\n${frame}`), /"name" is not allowed/);
  assert.throws(() => parseLog(`${h({ user_id: 'u1' })}\n${frame}`), /"user_id" is not allowed/);
  assert.throws(() => parseLog(`${h({})}\n${JSON.stringify({ t: 0, j: { left_eye: [0, 0, 0, 1] } })}`), /face point "left_eye"/);
  assert.throws(() => parseLog(`${h({})}\n${JSON.stringify({ t: 0, j: {}, w: {} })}`), /"w" is not allowed/);
  assert.throws(() => parseLog(`${h({})}\n${JSON.stringify({ t: 0, j: { mouth: [0, 0, 0, 1] } })}`), /unknown joint/);
  assert.throws(() => parseLog(`${h({})}\n${JSON.stringify({ t: 5, j: {} })}\n${JSON.stringify({ t: 1, j: {} })}`), /line 3: time goes backwards/);
  assert.throws(() => parseLog(`${h({ format: 'x' })}\n${frame}`), /format/);
  assert.throws(() => parseLog(`${h({ exercise: 'flying' })}\n${frame}`), /unknown exercise/);
  assert.throws(() => parseLog(`${h({})}\n{oops`), /line 2: not JSON/);
  assert.throws(() => parseLog(h({})), /no frames/);
  assert.throws(() => parseLog(''), /empty/);
});

test('log: serialize drops header keys that are not allowed and face points', () => {
  const l = log(set(1));
  (l.header as Record<string, unknown>).owner = 'someone';
  l.frames[0].j.left_eye = [0, 0, 0, 1];
  const text = serializeLog(l);
  assert.ok(!text.includes('someone') && !text.includes('left_eye'));
  assert.doesNotThrow(() => parseLog(text));
});

test('labels: types, counts, and a negative clip must have count 0', () => {
  const ok = parseLabels(JSON.stringify({ _how: 'note', a: { count: 5, type: 'full' }, b: { count: 0, type: 'knee', note: 'x' } }));
  assert.deepEqual(ok, { a: { count: 5, type: 'full' }, b: { count: 0, type: 'knee', note: 'x' } });
  assert.throws(() => parseLabels(JSON.stringify({ a: { count: 2, type: 'knee' } })), /count 0/);
  assert.throws(() => parseLabels(JSON.stringify({ a: { count: 1, type: 'jump' } })), /type must be/);
  assert.throws(() => parseLabels(JSON.stringify({ a: { count: -1, type: 'full' } })), /whole number/);
  assert.throws(() => parseLabels(JSON.stringify({ a: { count: 1.5, type: 'full' } })), /whole number/);
  assert.deepEqual(CLIP_TYPES, ['full', 'knee', 'half', 'sag', 'pike', 'bounce', 'facing', 'idle']);
});

test('runner: feeds the phone referee; same log twice gives the identical result (determinism)', () => {
  const l = log(set(4, (k) => ({ legs: k === 1 ? 'knees' : 'straight' })));
  const a = runLog(l), b = runLog(parseLog(serializeLog(l))), c = runLog(l);
  assert.equal(a.counted, 3);
  assert.equal(a.attempts, 4);
  assert.deepEqual(a, c, 'same frames, same result');
  assert.deepEqual(a.counted, b.counted, 'a saved and re-read log judges the same');
  assert.equal(a.reasons.filter(Boolean).length, 1);
});

const score = (type: ClipScore['type'], want: number, counted: number, ms = 60000) =>
  scoreClip('c', { count: want, type }, { counted, attempts: counted, reasons: [], durationMs: ms });

test('score: exact, within 1, over, under, false accepts, phantoms', () => {
  assert.deepEqual([score('full', 5, 5).exact, score('full', 5, 4).within1, score('full', 5, 3).within1], [true, true, false]);
  assert.deepEqual([score('full', 5, 7).over, score('full', 5, 3).under, score('full', 5, 7).falseAccepts], [2, 2, 0]);
  assert.equal(score('knee', 0, 2).falseAccepts, 2);
  assert.equal(score('idle', 0, 2).falseAccepts, 0, 'idle counts as phantoms, not false accepts');
  assert.equal(score('idle', 0, 2).phantoms, 2);
});

test('summary: percent, phantom reps per minute of idle footage, under-count share; gate failures', () => {
  const s = [score('full', 10, 10), score('full', 10, 9), score('knee', 0, 1), score('idle', 0, 1, 30000), score('idle', 0, 0, 30000)];
  const all = summarizeClips('all', s);
  assert.deepEqual([all.clips, all.exactPct, all.within1Pct, all.overClips, all.falseAccepts, all.phantomsPerMin, all.underPct], [5, 40, 100, 2, 1, 1, 5]);
  const rows = summarizeByType(s);
  assert.deepEqual(rows.map((r) => r.group), ['full', 'knee', 'idle', 'all']);
  assert.equal(rows[0].phantomsPerMin, null, 'no idle footage, no phantom rate');
  const fails = gateFailures(rows, 1);
  assert.ok(fails.some((f) => /false accepts 1/.test(f)));
  assert.ok(fails.some((f) => /phantom/.test(f)));
  assert.ok(fails.some((f) => /exact 50%/.test(f)));
  assert.ok(fails.some((f) => /only 1 negative/.test(f)));
  assert.ok(!fails.some((f) => /under-count/.test(f)), '5% is allowed');
  assert.match(formatTable(rows), /^type +clips/);
});

test('docs/referee-fixtures: every clip parses, has a label, and its name says synthetic or real', () => {
  const dir = new URL('../../../../docs/referee-fixtures/', import.meta.url);
  const labels = parseLabels(readFileSync(new URL('labels.json', dir), 'utf8'));
  const files = readdirSync(dir).filter((f) => f.endsWith('.jsonl'));
  assert.ok(files.length >= 16);
  for (const f of files) {
    const l = parseLog(readFileSync(new URL(f, dir), 'utf8'));
    assert.ok(f.slice(0, -6) in labels, `${f} has a label`);
    assert.equal(l.header.synthetic, f.startsWith('syn_'), `${f}: synthetic clips are named syn_`);
  }
});
