// node --experimental-strip-types --no-warnings packages/core/referee/tools/to-log.ts <recording.json> "<source text>" > out.jsonl
// Turns a phone "Record fixture" file (or a web "Save landmarks" file) into a landmark log for docs/referee-fixtures.
// Keeps only the referee's body points (no eyes or ears), drops the device text and any other field. Prints to stdout.
import { readFileSync } from 'node:fs';
import { LOG_FORMAT, parseLog, serializeLog } from '../harness.ts';
import { parseRecording } from '../recording.ts';
import { parseLandmarkFile } from '../replay.ts';

const [file, source] = process.argv.slice(2);
if (!file) {
  console.error('usage: to-log.ts <recording.json> "<source: phone, place, distance, light (never a name)>"');
  process.exit(2);
}
try {
  const text = readFileSync(file, 'utf8');
  let out;
  try {
    const r = parseRecording(text);
    if (!r.exercise || !r.aspect) throw new Error('the recording has no exercise or aspect');
    out = { header: { format: LOG_FORMAT, exercise: r.exercise, aspect: r.aspect, fps: r.fps, synthetic: r.synthetic }, frames: r.frames };
  } catch {
    const p = parseLandmarkFile(text);
    out = { header: { format: LOG_FORMAT, exercise: p.exercise, aspect: p.aspect, fps: 30, synthetic: false }, frames: p.frames };
  }
  const log = serializeLog({ header: { ...out.header, ...(source ? { source } : {}) } as Parameters<typeof serializeLog>[0]['header'], frames: out.frames });
  parseLog(log); // the same checks the harness runs
  process.stdout.write(log);
} catch (e) {
  console.error(`to-log failed: ${(e as Error).message}`);
  process.exit(1);
}
