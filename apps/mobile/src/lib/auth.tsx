import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import type { Session } from '@supabase/supabase-js';
import { onceByKey, type Profile } from '@pr/core';
import { supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession(); // closes the web popup after an OAuth redirect

type Status = 'loading' | 'unconfigured' | 'signedOut' | 'signedIn';
type Auth = {
  status: Status;
  session: Session | null;
  profile: Profile | null;
  profileError: string | null;
  refreshProfile: () => Promise<void>;
};

const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<Status>(supabase ? 'loading' : 'unconfigured');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!supabase || !s) return setProfile(null);
    const { data, error } = await supabase.from('profiles').select('*').eq('id', s.user.id).single();
    setProfileError(error ? error.message : null);
    setProfile(data);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    const apply = async (s: Session | null) => {
      setSession(s);
      await loadProfile(s);
      setStatus(s ? 'signedIn' : 'signedOut');
    };
    supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      // Defer: calling Supabase inside this callback can deadlock (documented supabase-js caveat).
      setTimeout(() => apply(s), 0);
    });
    return () => data.subscription.unsubscribe();
  }, [loadProfile]);

  const refreshProfile = useCallback(() => loadProfile(session), [loadProfile, session]);

  return <Ctx.Provider value={{ status, session, profile, profileError, refreshProfile }}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}

/** Swaps the Google code for a session, once per code: the browser result below and /auth-callback both call it. */
export const completeSignIn = onceByKey(async (code) => {
  if (!supabase) throw new Error('Backend not configured');
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) throw error;
});

/** Google sign-in. Web: full-page redirect. Native: in-app browser, then swap the code for a session. */
export async function signInWithGoogle(): Promise<void> {
  if (!supabase) throw new Error('Backend not configured');
  if (Platform.OS === 'web') {
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
    if (error) throw error;
    return;
  }
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return; // user closed the browser
  const params = new URL(result.url).searchParams;
  const code = params.get('code');
  if (!code) throw new Error(params.get('error_description') ?? 'Google sign-in failed');
  await completeSignIn(code);
}
