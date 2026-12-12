import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, render } from './build-setup.ts';

const m = (name: string, bytes: number) => ({ name, sql: 'x'.repeat(bytes) });

test('packs whole files in order, never over the limit', () => {
  const chunks = plan([m('1_a.sql', 500), m('2_b.sql', 500), m('3_c.sql', 900), m('4_d.sql', 100)], 1500);
  assert.deepEqual(chunks.map((c) => c.map((x) => x.name)), [['1_a.sql', '2_b.sql'], ['3_c.sql', '4_d.sql']]);
});

test('a single file over the limit is an error, not a silent split', () => {
  assert.throws(() => plan([m('1_big.sql', 2000)], 1500), /1_big.sql alone/);
});

test('each chunk is one transaction and records what it ran', () => {
  const sql = render([{ name: '20261210000000_init.sql', sql: 'create table t();' }], 1, 4);
  assert.match(sql, /^-- PR Exercise database setup: chunk 01 of 04/);
  assert.ok(sql.indexOf('begin;') < sql.indexOf('create table t();') && sql.trimEnd().endsWith('commit;'));
  assert.match(sql, /values \('20261210000000', 'init'\)/);
});
