'use client';
// Page frame. Wide screens: sidebar. Phones (<= 800px): small top bar + rounded bottom tab bar with a floating "+".
// Signed-out redirects happen in SessionProvider (lib/session.tsx); here: not set up → onboarding form.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { BRAND } from '@pr/core';
import { db } from '../lib/db';
import { useLoad, useOnline } from '../lib/hooks';
import { MeContext, loadProfile, useSession } from '../lib/session';
import { ErrorBox, Skeleton } from './States';
import { Onboarding } from './Onboarding';
import { QuickSheet } from './QuickSheet';
import { ThemePicker } from './ThemePicker';
import { ArenaIcon, HomeIcon, NutritionIcon, PlusIcon, ProfileIcon, ProgressIcon } from './Icons';

const HOME = { href: '/', label: 'Home', icon: HomeIcon };
const PROGRESS = { href: '/progress/', label: 'Progress', icon: ProgressIcon };
const ARENA = { href: '/arena/', label: 'Arena', icon: ArenaIcon };
const FOOD = { href: '/nutrition/', label: 'Nutrition', icon: NutritionIcon };
const PROFILE = { href: '/profile/', label: 'Profile', icon: ProfileIcon };
const SIDE = [HOME, PROGRESS, ARENA, FOOD, PROFILE];
/** Bottom bar: two tabs, the "+", two tabs. Nutrition is reached from Home and the "+" sheet. */
const TABS_LEFT = [HOME, PROGRESS];
const TABS_RIGHT = [ARENA, PROFILE];

const here = (path: string, href: string) => (path.replace(/\/+$/, '') || '/') === (href.replace(/\/+$/, '') || '/');

/** Low-end devices get solid surfaces instead of backdrop blur (blur is the most expensive thing in the glass look). */
function useLiteGlass() {
  useEffect(() => {
    const n = navigator as Navigator & { deviceMemory?: number };
    const low = (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2;
    document.documentElement.classList.toggle('lite', low);
  }, []);
}

export function Shell({ children }: { children: React.ReactNode }) {
  useLiteGlass();
  const path = usePathname();
  const online = useOnline();
  const session = useSession();
  const profile = useLoad(session ? session.user.id : null, () => loadProfile(session!.user.id));
  const sheet = useRef<HTMLDialogElement>(null);
  const openSheet = () => sheet.current?.showModal();
  const tab = (t: typeof HOME) => (
    <Link key={t.href} href={t.href} className="tab" aria-current={here(path, t.href) ? 'page' : undefined}>
      <t.icon /><span>{t.label}</span>
    </Link>
  );

  let body: React.ReactNode;
  if (!db()) body = <ErrorBox message="This build has no Supabase settings. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see .env.example) and rebuild." />;
  else if (!session || (profile.loading && !profile.data)) body = <Skeleton h={300} label="Loading your account" />;
  else if (!profile.data) body = <ErrorBox message={profile.error ?? 'Could not load your profile.'} retry={profile.reload} />;
  else if (!profile.data.onboarded_at) body = <Onboarding userId={session.user.id} onDone={profile.reload} />;
  else body = <MeContext.Provider value={{ session, profile: profile.data, reload: profile.reload }}>{children}</MeContext.Provider>;

  const name = profile.data?.display_name;
  const ready = !!profile.data?.onboarded_at; // tabs and "+" only once there is an app to move around in
  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <nav className="side blur" aria-label="Main">
        <div className="brand"><span className="badge" aria-hidden>{BRAND.badge}</span>{BRAND.name}</div>
        {ready && (
          <>
            <div className="nav stack" style={{ gap: 4 }}>
              {SIDE.map((n) => (
                <Link key={n.href} href={n.href} aria-current={here(path, n.href) ? 'page' : undefined}><n.icon size={20} />{n.label}</Link>
              ))}
            </div>
            <button type="button" className="primary" onClick={openSheet} aria-haspopup="dialog"><PlusIcon size={20} />Quick actions</button>
          </>
        )}
        {session && (
          <div className="who">
            {name && <span className="muted">Signed in as <strong style={{ color: 'var(--text)' }}>{name}</strong></span>}
            <button onClick={() => db()!.auth.signOut()}>Sign out</button>
          </div>
        )}
        <ThemePicker />
      </nav>
      <header className="topbar blur">
        <div className="brand"><span className="badge" aria-hidden>{BRAND.badge}</span>{BRAND.name}</div>
        {/* Before onboarding there is no Profile tab, so sign-out stays reachable here. */}
        <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <ThemePicker />
          {session && !ready && <button onClick={() => db()!.auth.signOut()}>Sign out</button>}
        </span>
      </header>
      <main id="main" className={ready ? 'with-tabs' : undefined}>
        {!online && <div className="banner" role="status">You’re offline. You’re seeing the last data that loaded; it updates when you reconnect.</div>}
        {body}
      </main>
      {ready && (
        <nav className="tabbar blur" aria-label="Main">
          {TABS_LEFT.map(tab)}
          <button type="button" className="fab" onClick={openSheet} aria-haspopup="dialog" aria-label="Quick actions"><PlusIcon /></button>
          {TABS_RIGHT.map(tab)}
        </nav>
      )}
      <QuickSheet ref={sheet} />
    </div>
  );
}
