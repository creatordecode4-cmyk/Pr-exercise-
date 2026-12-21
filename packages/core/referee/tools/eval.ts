// npm run referee:eval [-- --dir <folder>] [--gate]
// Replays every labelled landmark log in docs/referee-fixtures through the phone's referee (createSession) and prints
// per-clip results, a table per clip type, and the same clips under synthetic stress (noise, dropout, uneven fps,
// mirror, tempo ±20%). --gate: exit code 1 when a proposed merge-gate check fails (docs/referee-merge-gate.md).
// Exit code 2: a label points at a missing or broken file. Reads files only; sends nothing anywhere.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { NEGATIVE_TYPES, formatTable, gateFailures, parseLabels, parseLog, runLog, scoreClip, summarizeByType, type ClipScore } from '../harness.ts';
import { stressVariants } from '../stress.ts';
import { REFEREE_VERSION } from '../replay.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--dir');
const dir = resolve(at >= 0 && args[at + 1] ? args[at + 1] : new URL('../../../../docs/referee-fixtures/', import.meta.url).pathname);
const gate = args.includes('--gate');

let labels;
try { labels = parseLabels(readFileSync(resolve(dir, 'labels.json'), 'utf8')); } catch (e) {
  console.error(`labels.json: ${(e as Error).message}`);
  process.exit(2);
}
let broken = 0;
const scores: ClipScore[] = [];
const stressUp: string[] = [];
const stressRows: string[] = [];
console.log(`referee ${REFEREE_VERSION}  clips in ${dir}\n`);
console.log(`${'clip'.padEnd(26)} ${'type'.padEnd(7)} want  got  reasons (not counted)`);
for (const [name, label] of Object.entries(labels)) {
  const file = resolve(dir, `${name}.jsonl`);
  if (!existsSync(file)) { console.error(`missing: ${name}.jsonl`); broken++; continue; }
  let log;
  try { log = parseLog(readFileSync(file, 'utf8')); } catch (e) { console.error(`${name}.jsonl: ${(e as Error).message}`); broken++; continue; }
  const run = runLog(log);
  const s = scoreClip(name, label, run);
  scores.push(s);
  const mark = s.exact ? '  ' : s.over ? '!!' : ' -';
  const why = [...new Set(run.reasons.filter(Boolean))].join(' | ');
  console.log(`${mark}${name.padEnd(24)} ${label.type.padEnd(7)} ${String(label.count).padStart(4)} ${String(run.counted).padStart(4)}  ${why}`);
  // Stress: the same clip changed; noise and dropout must never ADD reps.
  const cells = stressVariants(log.frames, log.header.aspect).map((v) => {
    const c = runLog({ header: log.header, frames: v.frames }).counted;
    if ((v.kind === 'noise' || v.kind === 'dropout' || v.kind === 'fps') && c > run.counted) stressUp.push(`${name} ${v.kind}: ${run.counted} -> ${c}`);
    return `${v.kind} ${c}`;
  });
  stressRows.push(`${name.padEnd(26)} base ${run.counted}  ${cells.join('  ')}`);
}
const unlabelled = readdirSync(dir).filter((f) => f.endsWith('.jsonl') && !(f.slice(0, -6) in labels));
if (unlabelled.length) console.log(`\nnot in labels.json (skipped): ${unlabelled.join(', ')}`);

const rows = summarizeByType(scores);
console.log(`\n${formatTable(rows)}`);
console.log(`\nstress (counted reps per variant):\n${stressRows.join('\n')}`);
console.log(stressUp.length ? `\nSTRESS RAISED THE COUNT:\n  ${stressUp.join('\n  ')}` : '\nstress: noise, dropout and uneven fps never raised a count');
const negatives = scores.filter((s) => NEGATIVE_TYPES.includes(s.type)).length;
const fails = [...gateFailures(rows, negatives), ...(stressUp.length ? ['synthetic stress raised a count'] : [])];
console.log(`\nproposed merge gate: ${fails.length ? `NOT MET\n  ${fails.join('\n  ')}` : 'met'}`);
if (!scores.some((s) => !s.name.startsWith("syn_"))) {
  console.log('All clips are SYNTHETIC: these numbers say nothing about real phones yet.');
}
process.exit(broken ? 2 : gate && fails.length ? 1 : 0);
