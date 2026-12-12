import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authRedirect } from './authRoute.ts';

test('signed out: protected pages go to /login; login, callback and privacy stay', () => {
  for (const p of ['/', '/arena/', '/nutrition', '/nutrition/']) assert.equal(authRedirect(p, 'out'), '/login', p);
  for (const p of ['/login', '/login/', '/auth/callback/', '/privacy/']) assert.equal(authRedirect(p, 'out'), null, p);
  assert.equal(authRedirect('/login/', 'out', '?error=auth'), null, 'error message stays visible');
});

test('signed in: /login goes home, except while setting a new password', () => {
  assert.equal(authRedirect('/login/', 'in'), '/');
  assert.equal(authRedirect('/login/', 'in', '?reset=1'), null);
  for (const p of ['/', '/arena/', '/auth/callback/', '/privacy/']) assert.equal(authRedirect(p, 'in'), null, p);
});

test('still loading: never redirect (no flash, no double redirect)', () => {
  for (const p of ['/', '/login/', '/arena/']) assert.equal(authRedirect(p, 'loading'), null);
});

test('old /signin URL forwards to /login', () => {
  assert.equal(authRedirect('/signin/', 'out'), '/login');
  assert.equal(authRedirect('/signin', 'in'), '/login');
});
