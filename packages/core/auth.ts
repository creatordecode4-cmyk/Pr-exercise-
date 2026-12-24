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

/**
 * Runs `run` at most once per key; later calls with the same key get the same promise (a failure too). For the Google
 * sign-in code: on Android both the in-app browser and the /auth-callback route receive it, and it works only once.
 */
export function onceByKey<T>(run: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const seen = new Map<string, Promise<T>>();
  return (key) => {
    let p = seen.get(key);
    if (!p) seen.set(key, (p = run(key)));
    return p;
  };
}
