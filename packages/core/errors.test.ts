import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFLINE_TEXT, friendlyError, scrub } from './errors.ts';

test('network failures from RN, browsers and Node read as offline', () => {
  for (const m of ['Network request failed', 'TypeError: Failed to fetch', 'Load failed', 'fetch failed', 'NetworkError when attempting to fetch resource.'])
    assert.equal(friendlyError(new Error(m)), OFFLINE_TEXT, m);
});

test('server messages pass through; empty ones get a default', () => {
  assert.equal(friendlyError(new Error('battle not found')), 'battle not found');
  assert.equal(friendlyError('rate limited'), 'rate limited');
  assert.equal(friendlyError(new Error('')), 'Something went wrong. Try again.');
  assert.equal(friendlyError(null), 'Something went wrong. Try again.');
});

test('scrub removes personal bits from error text', () => {
  const raw = 'Upload for rohan.k@gmail.com failed: row 00000000-0000-0000-0000-00000000000a at https://x.supabase.co/rest/v1/a?id=5 ' +
    'token eyJhbGciOi.abc.def phone +91 98765 43210';
  const out = scrub(raw);
  for (const bad of ['rohan', 'gmail', '0000-0000', 'supabase.co', 'eyJ', '98765']) assert.ok(!out.includes(bad), `${bad} in ${out}`);
  assert.match(out, /<email>.*<id>.*<url>.*<token>.*<n>/);
  assert.equal(scrub('Cannot read properties of undefined (reading map)'), 'Cannot read properties of undefined (reading map)');
  assert.equal(scrub('x'.repeat(500)).length, 200);
});
