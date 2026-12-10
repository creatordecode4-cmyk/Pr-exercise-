'use client';
// Sign in with the same account as the phone app. New accounts are made on the phone (onboarding lives there).
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BRAND } from '@pr/core';
import { db, friendly } from '../../lib/db';
import { useOnline } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { ErrorBox } from '../../components/States';

export default function SignIn() {
  const router = useRouter();
  const session = useSession();
  const online = useOnline();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (session) router.replace('/'); }, [session, router]);

  async function run(fn: () => Promise<{ error: { message: string } | null }>) {
    setBusy(true); setError(null);
    try { const { error } = await fn(); if (error) setError(error.message); }
    catch (e) { setError(friendly(e, navigator.onLine)); }
    finally { setBusy(false); }
  }

  const c = db();
  return (
    <main id="main" style={{ maxWidth: 420, margin: '10vh auto' }}>
      <div className="brand"><span className="badge" aria-hidden>{BRAND.badge}</span>{BRAND.name}</div>
      <h1>Welcome <em className="serif">back</em></h1>
      <p className="muted">Sign in with your phone app account.</p>
      {!c && <ErrorBox message="This build has no Supabase settings (see .env.example)." />}
      {!online && <div className="banner" role="status">You're offline. Signing in needs a connection.</div>}
      {error && <ErrorBox message={error} />}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (c && email && password) run(() => c.auth.signInWithPassword({ email: email.trim(), password })); }}>
        <label className="stack" style={{ gap: 4 }}><span className="label">Email</span>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="stack" style={{ gap: 4 }}><span className="label">Password</span>
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="primary" type="submit" disabled={busy || !c || !online}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" disabled={busy || !c || !online}
          onClick={() => run(() => c!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/' } }))}>
          Continue with Google
        </button>
      </form>
      <p className="muted">No account yet? Create one in the phone app.</p>
    </main>
  );
}
