// TEMPORARY (fix/web-auth-loop): safe sign-in diagnostics. Remove once Google login is confirmed working live.
// Records only: was a code present, did the exchange succeed, and the error text. Never the code or any token.
const KEY = 'auth-debug';
export type AuthDebug = { codePresent: boolean; exchanged: boolean; error: string | null };

export const authDebugOn = process.env.NEXT_PUBLIC_AUTH_DEBUG === '1';

/** Called by /auth/callback. Always logs to the console; keeps the last result for the /login debug line. */
export function authDebug(d: AuthDebug): void {
  // Error text from Supabase never contains the code, but cap and strip anything code/token-shaped anyway.
  const safe = { ...d, error: d.error ? d.error.replace(/[A-Za-z0-9_-]{24,}/g, '[redacted]').slice(0, 200) : null };
  console.info('[auth-callback]', safe);
  try { sessionStorage.setItem(KEY, JSON.stringify(safe)); } catch { /* private mode: console only */ }
}

/** The last callback result, for the debug line on /login?error=auth (only when NEXT_PUBLIC_AUTH_DEBUG=1). */
export function lastAuthDebug(): AuthDebug | null {
  if (!authDebugOn) return null;
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}
