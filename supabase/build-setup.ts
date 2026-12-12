// Combines supabase/migrations into paste-sized chunks for the Supabase SQL Editor (docs/db-setup/).
//   node --experimental-strip-types supabase/build-setup.ts          write the chunks
//   node --experimental-strip-types supabase/build-setup.ts --check  fail if they are out of date
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const LIMIT = 30_000; // bytes per chunk, headers included: small enough to paste from a phone

export type Mig = { name: string; sql: string };

/** Whole migration files, in order, packed greedily into chunks whose measured size stays under `limit`.
 *  Never splits a file. `measure` is the final byte size of a chunk (the rendered SQL in real use). */
export function plan(migs: Mig[], limit = LIMIT, measure = (c: Mig[]) => c.reduce((n, m) => n + Buffer.byteLength(m.sql), 0)): Mig[][] {
  const chunks: Mig[][] = [];
  let cur: Mig[] = [];
  for (const m of migs) {
    if (measure([m]) > limit) throw new Error(`${m.name} alone is over ${limit} bytes: split the migration`);
    if (cur.length && measure([...cur, m]) > limit) { chunks.push(cur); cur = []; }
    cur.push(m);
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function render(chunk: Mig[], i: number, total: number): string {
  const version = (m: Mig) => m.name.split('_')[0];
  return [
    `-- PR Exercise database setup: chunk ${pad(i)} of ${pad(total)}. Paste the WHOLE file into Supabase > SQL Editor, then Run.`,
    `-- Run the chunks in order (see README.md). One transaction: if anything fails, nothing from this chunk is saved.`,
    `-- Contains: ${chunk.map((m) => m.name).join(', ')}`,
    `-- Generated from supabase/migrations by supabase/build-setup.ts. Do not edit by hand. No keys or secrets.`,
    'begin;',
    // Same bookkeeping table the Supabase CLI uses, so a later `supabase db push` skips what ran here.
    'create schema if not exists supabase_migrations;',
    'create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);',
    ...chunk.flatMap((m) => [
      '',
      `-- ======================= ${m.name} =======================`,
      m.sql.trimEnd(),
      `insert into supabase_migrations.schema_migrations (version, name) values ('${version(m)}', '${m.name.replace(/^\d+_|\.sql$/g, '')}');`,
    ]),
    '',
    'commit;',
    '',
  ].join('\n');
}

function main() {
  const root = new URL('..', import.meta.url).pathname;
  const dir = join(root, 'supabase/migrations');
  const out = join(root, 'docs/db-setup');
  const migs = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
  const chunks = plan(migs, LIMIT, (c) => Buffer.byteLength(render(c, 99, 99)));
  const files = chunks.map((c, i) => [`${pad(i + 1)}_setup.sql`, render(c, i + 1, chunks.length)] as const);
  if (process.argv.includes('--check')) {
    const stale = files.filter(([f, body]) => { try { return readFileSync(join(out, f), 'utf8') !== body; } catch { return true; } });
    const extra = readdirSync(out).filter((f) => /^\d+_setup\.sql$/.test(f) && !files.some(([n]) => n === f));
    if (stale.length || extra.length) {
      console.error(`docs/db-setup is out of date (${[...stale.map(([f]) => f), ...extra].join(', ')}). Run: node --experimental-strip-types supabase/build-setup.ts`);
      process.exit(1);
    }
    return console.log(`docs/db-setup up to date (${files.length} chunks)`);
  }
  mkdirSync(out, { recursive: true });
  for (const [f, body] of files) { writeFileSync(join(out, f), body); console.log(f, Buffer.byteLength(body), 'bytes:', chunks[files.findIndex(([n]) => n === f)].map((m) => m.name).join(', ')); }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) main();
