// Google sends the browser back to prexercise:///auth-callback?code=... The router opens this screen while the sign-in
// finishes. AuthGate moves on (Home or onboarding) as soon as there is a session.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen } from '../components/Screen';
import { Button } from '../components/Button';
import { completeSignIn, useAuth } from '../lib/auth';
import { color, space, type } from '../theme';

export default function AuthCallback() {
  const { status } = useAuth();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // Wait for the stored session first: already signed in (the app re-opened on an old link) = nothing to swap.
    if (status === 'loading' || status === 'signedIn') return;
    // Web: supabase-js has already tried the code from the address bar (detectSessionInUrl), so never again here.
    if (!code || Platform.OS === 'web') { setFailed(true); return; }
    completeSignIn(code).catch(() => setFailed(true));
  }, [status, code]);

  return (
    <Screen nav={false}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.lg }}>
        {failed && status !== 'signedIn' ? (
          <>
            <Text style={[type.body, { textAlign: 'center' }]} accessibilityLiveRegion="assertive">Google sign-in did not finish. Please try again.</Text>
            <Button label="Back to sign in" onPress={() => router.replace('/sign-up')} />
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={color.accent} accessibilityLabel="Signing you in" />
            <Text style={type.body}>Signing you in…</Text>
          </>
        )}
      </View>
    </Screen>
  );
}
