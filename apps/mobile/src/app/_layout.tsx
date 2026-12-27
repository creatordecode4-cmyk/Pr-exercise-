import { Fragment, useEffect } from 'react';
import { Stack, router, useRootNavigationState, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { BarlowCondensed_700Bold, BarlowCondensed_800ExtraBold } from '@expo-google-fonts/barlow-condensed';
import { PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold_Italic } from '@expo-google-fonts/plus-jakarta-sans';
import { InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif';
import { themes } from '@pr/core';
import { color } from '../theme';
import { ThemeProvider } from '../lib/theme';
import { AuthProvider, useAuth } from '../lib/auth';
import { installErrorHandler } from '../lib/telemetry';
import { listenForTaps } from '../lib/push';

installErrorHandler();

export default function RootLayout() {
  // Keys must match `font` in theme.ts.
  const [loaded, error] = useFonts({
    BarlowCondensed_700Bold,
    BarlowCondensed_800ExtraBold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold_Italic,
    InstrumentSerif_400Regular_Italic,
  });
  useEffect(listenForTaps, []);
  // On font error, still render with system fonts instead of a blank app.
  if (!loaded && !error) return null;

  return (
    <AuthProvider>
      <ThemeProvider>
        {(name) => (
          // key: a theme change re-mounts the screens so they re-read the live tokens.
          <Fragment key={name}>
            <StatusBar style={themes[name].statusBar} />
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg }, animation: 'fade' }} />
          </Fragment>
        )}
      </ThemeProvider>
      <AuthGate />
    </AuthProvider>
  );
}

const PUBLIC = ['', 'sign-up']; // routes a signed-out user may see ('' = Welcome)
const CALLBACK = 'auth-callback'; // Google sign-in is finishing: stay until there is a session
const ANYONE = 'privacy'; // readable signed in or out, before or after onboarding

/** Single place that decides where a user belongs: signed out -> Welcome, not onboarded -> onboarding, else app. */
function AuthGate() {
  const { status, profile } = useAuth();
  const segment = useSegments()[0] ?? '';
  const navReady = !!useRootNavigationState()?.key;

  useEffect(() => {
    if (!navReady || status === 'loading' || segment === ANYONE) return;
    const signedIn = status === 'signedIn';
    if (!signedIn && !PUBLIC.includes(segment) && segment !== CALLBACK) router.replace('/');
    else if (signedIn && !profile?.onboarded_at && segment !== 'onboarding') router.replace('/onboarding');
    else if (signedIn && profile?.onboarded_at && (PUBLIC.includes(segment) || segment === 'onboarding' || segment === CALLBACK)) router.replace('/home');
  }, [navReady, status, profile?.onboarded_at, segment]);

  return null;
}
