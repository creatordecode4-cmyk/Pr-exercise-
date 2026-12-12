// Supabase Auth messages -> sentences people can act on. Shared by the web and phone apps.

const RULES: [needle: string, text: string][] = [
  ['invalid login credentials', 'Email or password is wrong, or no account exists. Try Sign up.'],
  ['provider is not enabled', 'Google sign-in is not set up yet.'],
  ['user already registered', 'This email already has an account. Sign in instead.'],
  ['password should be at least', 'Password must be at least 8 characters.'],
  ['email not confirmed', 'Please confirm your email first. Check your inbox.'],
];
export const AUTH_FALLBACK = 'Something went wrong. Please try again.';

/** Matches on a fragment, case-insensitive: Supabase wording varies slightly between versions. */
export function mapAuthError(message: string): string {
  const m = (message ?? '').toLowerCase();
  return RULES.find(([needle]) => m.includes(needle))?.[1] ?? AUTH_FALLBACK;
}
