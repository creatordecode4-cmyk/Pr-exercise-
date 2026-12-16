// npm run replay -- <file.json> [--exercise <id>]
// Replays a "Save landmarks" file through the app's own session code and prints every attempt's decision.
import { readFileSync } from 'node:fs';
import { formatReplay, parseLandmarkFile, replay } from '../replay.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--exercise');
const exercise = at >= 0 ? args[at + 1] : undefined;
const file = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
if (!file || (at >= 0 && !exercise)) {
  console.error('usage: npm run replay -- <file.json> [--exercise <id>]');
  process.exit(2);
}
try {
  const parsed = parseLandmarkFile(readFileSync(file, 'utf8'));
  const r = replay(parsed, { exercise });
  console.log(formatReplay(r, parsed.session));
  if (!parsed.session) console.log('note: no session info (format 1, or saved before "Go"): replayed from the first frame, live at once, with the app options');
} catch (e) {
  console.error(`replay failed: ${(e as Error).message}`);
  process.exit(1);
}
