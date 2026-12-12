import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTH_FALLBACK, mapAuthError } from './auth.ts';

test('mapAuthError: every known Supabase message', () => {
  assert.equal(mapAuthError('Invalid login credentials'), 'Email or password is wrong, or no account exists. Try Sign up.');
  assert.equal(mapAuthError('Unsupported provider: provider is not enabled'), 'Google sign-in is not set up yet.');
  assert.equal(mapAuthError('User already registered'), 'This email already has an account. Sign in instead.');
  assert.equal(mapAuthError('Password should be at least 6 characters.'), 'Password must be at least 8 characters.');
  assert.equal(mapAuthError('Email not confirmed'), 'Please confirm your email first. Check your inbox.');
});

test('mapAuthError: case-insensitive; unknown, empty and missing fall back', () => {
  assert.equal(mapAuthError('INVALID LOGIN CREDENTIALS'), mapAuthError('Invalid login credentials'));
  assert.equal(mapAuthError('Database error saving new user'), AUTH_FALLBACK);
  assert.equal(mapAuthError(''), AUTH_FALLBACK);
  assert.equal(mapAuthError(undefined as unknown as string), AUTH_FALLBACK);
  assert.equal(AUTH_FALLBACK, 'Something went wrong. Please try again.');
});
