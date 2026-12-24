import { ActivityIndicator } from 'react-native';
import { saveOnboarding } from '@pr/data';
import { Screen } from '../components/Screen';
import { ErrorNote } from '../components/ErrorNote';
import { DetailsWizard } from '../components/DetailsWizard';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { color } from '../theme';

export default function Onboarding() {
  const { session, profile, profileError, refreshProfile } = useAuth();
  // The profile did not load, so we can't know if this account is new. Saving here would restart an old account's plan.
  if (!profile) {
    return (
      <Screen nav={false}>
        {profileError ? <ErrorNote what="load your profile" error={profileError} onRetry={refreshProfile} />
          : <ActivityIndicator color={color.accent} accessibilityLabel="Loading your profile" />}
      </Screen>
    );
  }
  return (
    <DetailsWizard submit="Build my plan" intro="Eight short questions. Your plan adapts every week to how it actually went."
      initial={{ weight: '', height: '', age: '', pace: 'steady', pullupBar: false }}
      save={async (form) => (supabase && session ? saveOnboarding(supabase, session.user.id, form) : { form: 'You are signed out. Sign in again.' })}
      onDone={refreshProfile /* AuthGate then moves to Home */} />
  );
}
