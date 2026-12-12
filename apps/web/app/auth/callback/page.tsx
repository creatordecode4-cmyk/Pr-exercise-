'use client';
// Google, email-confirmation and password-reset links all return here with ?code=.
// Exchange it once, then replace (not push) so Back never lands here or on /login again.
// No code or a failed exchange goes to /login?error=auth, never back to Google (no loops).
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { db } from '../../../lib/db';

let handled: string | null = null; // React dev mode runs effects twice; a code can be exchanged only once

export default function AuthCallback() {
  const router = useRouter();
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('code');
    if (code && code === handled) return;
    handled = code;
    const c = db();
    const fail = () => router.replace('/login?error=auth');
    if (!code || !c) return fail();
    c.auth.exchangeCodeForSession(code).then(
      ({ data, error }) => {
        if (error || !data.session) return fail();
        // auth-js returns redirectType at runtime but leaves it out of the type (2.120). Revisit when typed.
        const kind = (data as { redirectType?: string | null }).redirectType;
        router.replace(kind === 'recovery' ? '/login?reset=1' : '/');
      },
      fail,
    );
  }, [router]);
  return <main id="main" style={{ maxWidth: 440, margin: '10vh auto' }} aria-busy="true"><p className="muted">Finishing sign-in…</p></main>;
}
