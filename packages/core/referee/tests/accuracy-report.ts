// Runs the referee over every labelled fixture and prints accuracy per exercise.
// Run: npm run referee:accuracy   (exit code 1 if a label points at a missing file or exercise)
// Add a real recording: save it from the dev "Record fixture" switch into tests/fixtures/, add a line to tests/labels.json.
import { readFileSync } from 'node:fs';
import { EXERCISES } from '../exercises/index.ts';
import { judgeSet } from '../engine.ts';
import { scoreFixture, summarize } from './accuracy.ts';

const dir = new URL('./fixtures/', import.meta.url);
const labels = JSON.parse(readFileSync(new URL('./labels.json', import.meta.url), 'utf8')) as Record<string, { exercise: string; reps: string } | string>;

const items: { exercise: string; synthetic: boolean; score: ReturnType<typeof scoreFixture> }[] = [];
let bad = 0;
for (const [name, label] of Object.entries(labels)) {
  if (typeof label === 'string') continue; // the "_how" note
  const ex = EXERCISES[label.exercise];
  let rec: { synthetic?: boolean; frames: [] };
  try { rec = JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')); } catch { console.error(`missing fixture: ${name}.json`); bad++; continue; }
  if (!ex) { console.error(`${name}: unknown exercise "${label.exercise}"`); bad++; continue; }
  const got = judgeSet(ex as Parameters<typeof judgeSet>[0], rec.frames).map((r) => r.valid);
  const score = scoreFixture(label.reps, got);
  items.push({ exercise: label.exercise, synthetic: rec.synthetic !== false, score });
  const mark = score.countExact && score.verdictHits === score.verdictTotal ? 'ok  ' : 'MISS';
  console.log(`${mark} ${name.padEnd(24)} expected ${label.reps.padEnd(14)} got ${got.map((v) => (v ? 'V' : 'x')).join('')}`);
}

console.log('\nexercise         source     files  exact count  reps want/got  verdicts right');
for (const r of summarize(items)) {
  console.log(`${r.exercise.padEnd(16)} ${r.source.padEnd(10)} ${String(r.fixtures).padStart(5)}  ${`${r.exactCounts}/${r.fixtures}`.padStart(11)}  ${`${r.expected}/${r.counted}`.padStart(14)}  ${`${r.verdictPct}%`.padStart(14)}`);
}
const untested = Object.keys(EXERCISES).filter((id) => !items.some((i) => i.exercise === id));
if (untested.length) console.log(`\nNo recordings yet: ${untested.join(', ')}`);
if (!items.some((i) => !i.synthetic)) console.log('All fixtures are SYNTHETIC: these numbers say nothing about real cameras yet.');
process.exit(bad ? 1 : 0);
