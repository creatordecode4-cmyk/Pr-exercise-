import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authRedirect } from './authRoute.ts';

test('signed out: protected pages go to /login; login, callback, privacy and terms stay', () => {
  for (const p of ['/', '/arena/', '/nutrition', '/nutrition/']) assert.equal(authRedirect(p, 'out'), '/login', p);
  for (const p of ['/login', '/login/', '/auth/callback/', '/privacy/', '/terms/']) assert.equal(authRedirect(p, 'out'), null, p);
  assert.equal(authRedirect('/login/', 'out', '?error=auth'), null, 'error message stays visible');
});

test('signed in: /login goes home, except while setting a new password', () => {
  assert.equal(authRedirect('/login/', 'in'), '/');
  assert.equal(authRedirect('/login/', 'in', '?reset=1'), null);
  for (const p of ['/', '/arena/', '/auth/callback/', '/privacy/', '/terms/']) assert.equal(authRedirect(p, 'in'), null, p);
});

test('still loading: never redirect (no flash, no double redirect)', () => {
  for (const p of ['/', '/login/', '/arena/']) assert.equal(authRedirect(p, 'loading'), null);
});

test('old /signin URL forwards to /login', () => {
  assert.equal(authRedirect('/signin/', 'out'), '/login');
  assert.equal(authRedirect('/signin', 'in'), '/login');
});

test('a sign-in code that lands on any other page is forwarded to the callback, never dropped', () => {
  // Supabase sends the code to the Site URL (/) when redirect_to is not on its Redirect URL list.
  for (const state of ['loading', 'out', 'in'] as const) {
    assert.equal(authRedirect('/', state, '?code=abc'), '/auth/callback?code=abc', state);
    assert.equal(authRedirect('/login/', state, '?code=abc'), '/auth/callback?code=abc', state);
  }
  assert.equal(authRedirect('/', 'out', '?error=access_denied&error_description=Denied'),
    '/auth/callback?error=access_denied&error_description=Denied', 'provider errors reach the callback too');
  assert.equal(authRedirect('/auth/callback/', 'out', '?code=abc'), null, 'already there');
  assert.equal(authRedirect('/login/', 'out', '?error=auth'), null, 'our own error flag is not forwarded');
});
