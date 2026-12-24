// Settings > Edit my details: the onboarding questions, filled in. saveProfileEdit keeps the plan's start date, loads
// and streak; a new pace re-plans only the days after today.
import { useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { router } from 'expo-router';
import { saveProfileEdit } from '@pr/data';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { Button } from '../components/Button';
import { ErrorNote } from '../components/ErrorNote';
import { DetailsWizard } from '../components/DetailsWizard';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useJourney } from '../lib/journey';
import { color, type } from '../theme';

const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
const leave = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

export default function EditDetails() {
  const { profile, refreshProfile } = useAuth();
  const { data: j, error, reload } = useJourney(profile);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <Screen nav={false}>
        <Heading size="h1" text="Details saved" highlight="saved" />
        <Text style={type.body} accessibilityLiveRegion="polite">Your plan's start date and streak did not change. Your calorie estimate uses the new numbers.</Text>
        <Button label="Done" onPress={leave} />
      </Screen>
    );
  }
  if (!profile || !j) {
    return (
      <Screen nav={false}>
        {error ? <ErrorNote what="load your details" error={error} onRetry={reload} /> : <ActivityIndicator color={color.accent} accessibilityLabel="Loading your details" />}
        <Button variant="secondary" label="Back" onPress={leave} />
      </Screen>
    );
  }
  return (
    <DetailsWizard submit="Save changes" intro="Your plan's start date, streak and training loads stay as they are." onExit={leave}
      initial={{
        goal: profile.goal ?? undefined, level: profile.level ?? undefined, sex: profile.sex ?? undefined, pace: j.plan.pace,
        pullupBar: j.plan.equipment.includes('pullup_bar'), weight: str(profile.weight_kg), height: str(profile.height_cm), age: str(profile.age),
      }}
      save={async (form) => (supabase ? saveProfileEdit(supabase, profile, j.plan, form) : { form: 'Backend not configured' })}
      onDone={async () => { setDone(true); await refreshProfile(); }} />
  );
}
