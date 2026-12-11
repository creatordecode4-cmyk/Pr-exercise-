'use client';
// Who is signed in, and their profile. Pages inside <Shell> get both from useMe().
import { createContext, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '@pr/core';
import { db } from './db';

export type Me = { session: Session; profile: Profile };
export const MeContext = createContext<Me | null>(null);
export const useMe = () => {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe outside <Shell>');
  return me;
};

/** undefined while checking, null when signed out. */
export function useSession(): Session | null | undefined {
  const [s, set] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const c = db();
    if (!c) return set(null);
    c.auth.getSession().then(({ data }) => set(data.session));
    const { data } = c.auth.onAuthStateChange((_e, session) => set(session));
    return () => data.subscription.unsubscribe();
  }, []);
  return s;
}

export async function loadProfile(userId: string): Promise<Profile> {
  const { data, error } = await db()!.from('profiles').select('*').eq('id', userId).single<Profile>();
  if (error) throw new Error(error.message);
  return data;
}
