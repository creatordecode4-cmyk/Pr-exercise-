import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFLINE_TEXT, friendlyError } from './errors.ts';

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
