'use client';
// Sidebar + page frame. Gates every page: signed out → /signin, not set up → finish on the phone.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { BRAND } from '@pr/core';
import { db } from '../lib/db';
import { useLoad, useOnline } from '../lib/hooks';
import { MeContext, loadProfile, useSession } from '../lib/session';
import { Empty, ErrorBox, Skeleton } from './States';

const NAV = [
  { href: '/', label: 'Dashboard' },
  { href: '/arena/', label: 'Battle Arena' },
  { href: '/nutrition/', label: 'Nutrition' },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const online = useOnline();
  const session = useSession();
  const profile = useLoad(session ? session.user.id : null, () => loadProfile(session!.user.id));

  useEffect(() => { if (session === null && db()) router.replace('/signin/'); }, [session, router]);

  let body: React.ReactNode;
  if (!db()) body = <ErrorBox message="This build has no Supabase settings. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see .env.example) and rebuild." />;
  else if (!session || (profile.loading && !profile.data)) body = <Skeleton h={300} label="Loading your account" />;
  else if (!profile.data) body = <ErrorBox message={profile.error ?? 'Could not load your profile.'} retry={profile.reload} />;
  else if (!profile.data.onboarded_at) body = (
    <div className="card"><Empty title="Finish setting up on your phone">Your goal, level and body stats are set in the phone app. Open it once, then come back here.</Empty></div>
  );
  else body = <MeContext.Provider value={{ session, profile: profile.data }}>{children}</MeContext.Provider>;

  const name = profile.data?.display_name;
  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <nav className="side" aria-label="Main">
        <div className="brand"><span className="badge" aria-hidden>{BRAND.badge}</span>{BRAND.name}</div>
        <div className="nav stack" style={{ gap: 4 }}>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={path === n.href || path + '/' === n.href ? 'page' : undefined}>{n.label}</Link>
          ))}
        </div>
        {session && (
          <div className="who">
            {name && <span className="muted">Signed in as <strong style={{ color: 'var(--text)' }}>{name}</strong></span>}
            <button onClick={() => db()!.auth.signOut()}>Sign out</button>
          </div>
        )}
      </nav>
      <main id="main">
        {!online && <div className="banner" role="status">You're offline. You're seeing the last data that loaded; it updates when you reconnect.</div>}
        {body}
      </main>
    </div>
  );
}
