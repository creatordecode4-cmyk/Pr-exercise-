// The ONE place that decides where a visitor belongs. Pure, so it is unit-tested (authRoute.test.ts).
// Used by <SessionProvider> in the root layout; pages never redirect on their own.

export type AuthState = 'loading' | 'in' | 'out';

const OPEN = ['/auth/callback', '/privacy', '/terms']; // anyone, any time (the callback redirects by itself)

/** Where to send the visitor, or null to stay. `search` is location.search. */
export function authRedirect(path: string, state: AuthState, search = ''): string | null {
  const p = path.replace(/\/+$/, '') || '/';
  // Supabase sends the sign-in code to the Site URL (/) instead of /auth/callback when redirect_to is not on
  // its Redirect URL list. Before this, the code landed on "/" with no session and was dropped -> /login loop.
  // Forward it (any state: it must not wait for the session check) so the callback exchanges it.
  const q = new URLSearchParams(search);
  if (p !== '/auth/callback' && (q.has('code') || q.has('error_description'))) return `/auth/callback?${q}`;
  if (state === 'loading' || OPEN.includes(p)) return null;
  if (p === '/signin') return '/login'; // old URL
  if (p === '/login') {
    // A password-reset link signs you in first, then you set the new password here.
    const resetting = new URLSearchParams(search).get('reset') === '1';
    return state === 'in' && !resetting ? '/' : null;
  }
  return state === 'out' ? '/login' : null;
}
