'use client';
// Sign in / Sign up for the web app. Same Supabase accounts as the phone app.
// Redirects after success are done by the one guard in lib/session.tsx (signed in on /login -> "/").
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AGE_GATE_TEXT, BRAND, MIN_AGE, mapAuthError } from '@pr/core';
import { db, googleEnabled } from '../../lib/db';
import { useOnline } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import { ErrorBox } from '../../components/States';
import { lastAuthDebug, type AuthDebug } from '../../lib/authDebug';

type Tab = 'signin' | 'signup';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OFFLINE = "You're offline. Connect to the internet and try again.";
const callbackUrl = () => `${window.location.origin}/auth/callback`;

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export default function Login() {
  const router = useRouter();
  const session = useSession();
  const online = useOnline();
  const c = db();
  const [tab, setTab] = useState<Tab>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [oldEnough, setOldEnough] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const googleLock = useRef(false); // blocks a second click before React re-renders the disabled button
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [reset, setReset] = useState(false);
  const [debug, setDebug] = useState<AuthDebug | null>(null); // TEMPORARY: NEXT_PUBLIC_AUTH_DEBUG=1 only

  useEffect(() => {
    // Static export: the query string only exists in the browser, so it is read after hydration.
    const q = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (q.get('error') === 'auth') { setError('Sign-in did not finish. Please try again.'); setDebug(lastAuthDebug()); }
    setReset(q.get('reset') === '1');
    // Back from Google's page restores this page from the cache with the button still "busy": unlock it.
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) { googleLock.current = false; setGoogleBusy(false); } };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const say = (message: string) => setError(navigator.onLine ? mapAuthError(message) : OFFLINE);
  const switchTab = (t: Tab) => { setTab(t); setError(null); setInfo(null); };

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null); setInfo(null);
    try { await fn(); } catch (e) { say(e instanceof Error ? e.message : ''); } finally { setBusy(false); }
  }

  const signIn = () => run(async () => {
    if (!EMAIL.test(email.trim()) || !password) return setError('Enter your email and password.');
    const { error } = await c!.auth.signInWithPassword({ email: email.trim(), password });
    if (error) say(error.message); // success: SIGNED_IN -> the guard replaces /login with "/"
  });

  const signUp = () => run(async () => {
    const problem = !name.trim() ? 'Enter your name.' : name.trim().length > 40 ? 'Name: 40 characters at most.'
      : !EMAIL.test(email.trim()) ? 'Enter a valid email.' : password.length < 8 ? 'Password must be at least 8 characters.'
      : password !== confirm ? 'The two passwords do not match.' : !oldEnough ? AGE_GATE_TEXT : null;
    if (problem) return setError(problem);
    const { data, error } = await c!.auth.signUp({
      email: email.trim(), password,
      // The profiles row is made by the database trigger (same as the phone app); it reads `name`.
      options: { emailRedirectTo: callbackUrl(), data: { name: name.trim() } },
    });
    if (error) return say(error.message);
    // With email confirmation on, an existing email comes back as a user with no identities and no error.
    if (data.user && data.user.identities?.length === 0) return say('User already registered');
    if (!data.session) setInfo('Check your email to confirm your account.');
    // With a session: SIGNED_IN -> the guard replaces /login with "/".
  });

  const forgot = () => run(async () => {
    if (!EMAIL.test(email.trim())) return setError('Enter your email above first, then tap "Forgot password?".');
    const { error } = await c!.auth.resetPasswordForEmail(email.trim(), { redirectTo: callbackUrl() });
    if (error) return say(error.message);
    setInfo('If that email has an account, we sent a link to reset the password. Open it in this browser.');
  });

  const setNewPassword = () => run(async () => {
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password !== confirm) return setError('The two passwords do not match.');
    const { error } = await c!.auth.updateUser({ password });
    if (error) return say(error.message);
    router.replace('/');
  });

  async function google() {
    if (googleLock.current || !c) return;
    if (tab === 'signup' && !oldEnough) return setError(AGE_GATE_TEXT);
    googleLock.current = true; setGoogleBusy(true); setError(null); setInfo(null);
    const fail = (message: string) => { say(message); googleLock.current = false; setGoogleBusy(false); };
    if ((await googleEnabled()) === false) return fail('provider is not enabled');
    try {
      // The SDK leaves for Google itself; on success this page unloads, so the button stays disabled.
      const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: callbackUrl() } });
      if (error) fail(error.message);
    } catch (e) {
      fail(e instanceof Error ? e.message : '');
    }
  }

  const off = busy || !c || !online;
  if (session === undefined && c) return <main id="main" style={{ maxWidth: 440, margin: '10vh auto' }} aria-busy="true"><p className="muted">Loading…</p></main>;

  return (
    <main id="main" style={{ maxWidth: 440, margin: '8vh auto', padding: '0 20px' }}>
      <div className="brand"><span className="badge" aria-hidden>{BRAND.badge}</span>{BRAND.name}</div>
      {!c && <ErrorBox message="This build has no Supabase settings (see .env.example)." />}
      {!online && <div className="banner" role="status">{OFFLINE}</div>}

      {reset ? (
        <>
          <h1>New <em className="serif">password</em></h1>
          {error && <div className="err" role="alert">{error}</div>}
          <form className="stack" onSubmit={(e) => { e.preventDefault(); setNewPassword(); }}>
            <label className="stack" style={{ gap: 4 }}><span className="label">New password (8+ characters)</span>
              <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <label className="stack" style={{ gap: 4 }}><span className="label">Confirm new password</span>
              <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
            <button className="primary" type="submit" disabled={off}>{busy ? 'Saving…' : 'Save password'}</button>
          </form>
        </>
      ) : (
        <>
          <div className="row" role="tablist" aria-label="Sign in or sign up" style={{ gap: 8, margin: '24px 0 16px' }}>
            {(['signin', 'signup'] as const).map((t) => (
              <button key={t} role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls="auth-panel"
                onClick={() => switchTab(t)} style={{ flex: 1 }}>{t === 'signin' ? 'Sign in' : 'Sign up'}</button>
            ))}
          </div>

          <section id="auth-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="stack">
            <h1 style={{ margin: 0 }}>{tab === 'signin' ? <>Welcome <em className="serif">back</em></> : <>Create your <em className="serif">account</em></>}</h1>

            {tab === 'signup' && (
              <label className="row" style={{ gap: 10, alignItems: 'center' }}>
                <input type="checkbox" checked={oldEnough} onChange={(e) => setOldEnough(e.target.checked)} style={{ width: 20, height: 20, minHeight: 0 }} />
                <span>I am {MIN_AGE} or older</span>
              </label>
            )}

            <button type="button" onClick={google} disabled={googleBusy || !c || !online} aria-busy={googleBusy}
              style={{ background: '#fff', color: '#1f1f1f', borderColor: '#dadce0' }}>
              <GoogleLogo />
              {googleBusy ? 'Opening Google…' : tab === 'signin' ? 'Continue with Google' : 'Sign up with Google'}
            </button>
            <p className="muted" style={{ textAlign: 'center', margin: 0 }}>or with email</p>

            {error && <div className="err" role="alert">{error}</div>}
            {debug && (
              <p className="muted" data-testid="auth-debug" style={{ fontSize: 12, margin: 0, fontFamily: 'monospace' }}>
                debug: code {debug.codePresent ? 'present' : 'missing'}, exchange {debug.exchanged ? 'ok' : 'failed'}{debug.error ? ` — ${debug.error}` : ''}
              </p>
            )}
            {info && <div className="banner" role="status">{info}</div>}

            <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); if (tab === 'signin') signIn(); else signUp(); }}>
              {tab === 'signup' && (
                <label className="stack" style={{ gap: 4 }}><span className="label">Name</span>
                  <input autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
              )}
              <label className="stack" style={{ gap: 4 }}><span className="label">Email</span>
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label className="stack" style={{ gap: 4 }}><span className="label">{tab === 'signup' ? 'Password (8+ characters)' : 'Password'}</span>
                <input type="password" autoComplete={tab === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
              {tab === 'signup' && (
                <label className="stack" style={{ gap: 4 }}><span className="label">Confirm password</span>
                  <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
              )}
              <button className="primary" type="submit" disabled={off}>
                {busy ? 'Please wait…' : tab === 'signin' ? 'Sign in' : 'Create account'}
              </button>
              {tab === 'signin' && <button type="button" onClick={forgot} disabled={off}>Forgot password?</button>}
            </form>
            <p className="muted" style={{ fontSize: 13 }}>By continuing you agree to our <a href="/privacy/">privacy policy</a>.</p>
          </section>
        </>
      )}
    </main>
  );
}
