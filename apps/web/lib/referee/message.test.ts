import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickMessage, type MessageInput } from './message.ts';

const base: MessageInput = { note: null, rep: null, banner: null, track: null, tip: null, idle: 'Good form', calm: ['Move the phone back'] };

test('one message: most important first', () => {
  assert.deepEqual(pickMessage(base), { text: 'Good form', tone: 'calm' });
  assert.deepEqual(pickMessage({ ...base, tip: 'Legs hidden' }), { text: 'Legs hidden', tone: 'calm' });
  assert.deepEqual(pickMessage({ ...base, tip: 'Legs hidden', track: 'Elbows not visible' }), { text: 'Elbows not visible', tone: 'bad' });
  assert.deepEqual(pickMessage({ ...base, track: 'x', banner: 'Hips sagging' }), { text: 'Hips sagging', tone: 'bad' });
  assert.deepEqual(pickMessage({ ...base, banner: 'Move the phone back' }), { text: 'Move the phone back', tone: 'calm' });
  assert.deepEqual(pickMessage({ ...base, banner: 'Hips sagging', rep: { text: 'Rep 3 counted', valid: true } }), { text: 'Rep 3 counted', tone: 'ok' });
  assert.deepEqual(pickMessage({ ...base, rep: { text: 'Rep 3 not counted', valid: false } }), { text: 'Rep 3 not counted', tone: 'bad' });
  assert.deepEqual(pickMessage({ ...base, rep: { text: 'r', valid: true }, note: 'Camera stopped' }), { text: 'Camera stopped', tone: 'bad' });
});
