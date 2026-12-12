// The ONE place that decides where a visitor belongs. Pure, so it is unit-tested (authRoute.test.ts).
// Used by <SessionProvider> in the root layout; pages never redirect on their own.

export type AuthState = 'loading' | 'in' | 'out';

const OPEN = ['/auth/callback', '/privacy']; // anyone, any time (the callback redirects by itself)

/** Where to send the visitor, or null to stay. `search` is location.search. */
export function authRedirect(path: string, state: AuthState, search = ''): string | null {
  const p = path.replace(/\/+$/, '') || '/';
  if (state === 'loading' || OPEN.includes(p)) return null;
  if (p === '/signin') return '/login'; // old URL
  if (p === '/login') {
    // A password-reset link signs you in first, then you set the new password here.
    const resetting = new URLSearchParams(search).get('reset') === '1';
    return state === 'in' && !resetting ? '/' : null;
  }
  return state === 'out' ? '/login' : null;
}
