'use client';
// Session for the whole web app, plus the one auth guard. Mounted once in app/layout.tsx.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '@pr/core';
import { db } from './db';
import { authRedirect } from './authRoute';

/** reload: fetch the profile again after the user edits it (Profile page). */
export type Me = { session: Session; profile: Profile; reload: () => void };
export const MeContext = createContext<Me | null>(null);
export const useMe = () => {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe outside <Shell>');
  return me;
};

const SessionContext = createContext<Session | null | undefined>(undefined);
/** undefined while checking, null when signed out. */
export const useSession = () => useContext(SessionContext);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  // No Supabase settings in this build: treat as signed out (the login page says what is missing).
  const [session, setSession] = useState<Session | null | undefined>(() => (db() ? undefined : null));
  const path = usePathname();
  const router = useRouter();
  const last = useRef<string | null>(null);

  // Single source: onAuthStateChange fires INITIAL_SESSION on subscribe (the stored session, read once),
  // then SIGNED_IN / SIGNED_OUT / TOKEN_REFRESHED. No separate getSession() racing it.
  useEffect(() => {
    const c = db();
    if (!c) return;
    // Only set state here: calling Supabase inside this callback can deadlock (supabase-js caveat).
    const { data } = c.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const state = session === undefined ? 'loading' : session ? 'in' : 'out';
    const target = authRedirect(path, state, window.location.search);
    // replace, not push: Back never returns to the login page. `last` stops a repeat of the same redirect.
    if (target?.startsWith('/auth/callback') && target !== last.current) {
      // TEMPORARY (fix/web-auth-loop): says where the code landed, never the code itself.
      console.info(`[auth] sign-in result arrived at ${path}, forwarding to /auth/callback. Add ${window.location.origin}/auth/callback to Supabase > Auth > Redirect URLs.`);
    }
    if (target && target !== last.current) router.replace(target);
    last.current = target;
  }, [session, path, router]);

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export async function loadProfile(userId: string): Promise<Profile> {
  const { data, error } = await db()!.from('profiles').select('*').eq('id', userId).single<Profile>();
  if (error) throw new Error(error.message);
  return data;
}
