// Settings > Edit my details: the onboarding questions, filled in. saveProfileEdit keeps the plan's start date, loads
// and streak; a new pace re-plans only the days after today.
import { useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { router } from 'expo-router';
import { DAYS_PER_WEEK, parseOnboarding, type OnboardingInput } from '@pr/core';
import { saveProfileEdit } from '@pr/data';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { Button } from '../components/Button';
import { ErrorNote } from '../components/ErrorNote';
import { DetailsWizard } from '../components/DetailsWizard';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useJourney } from '../lib/journey';
import { editCheckIn, useCheckIn } from '../lib/checkin';
import { color, type } from '../theme';

const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
const leave = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

export default function EditDetails() {
  const { profile, refreshProfile } = useAuth();
  const { data: j, error, reload } = useJourney(profile);
  const own = useCheckIn(profile);
  const [done, setDone] = useState(false);
  const [phoneSaved, setPhoneSaved] = useState(true);

  // The check-in's goal, level and days live on this phone: keep them in step with what was just saved.
  const finish = async (form: OnboardingInput) => {
    const r = parseOnboarding(form);
    if (r.ok && profile && j) {
      const { goal, level } = r.value;
      setPhoneSaved(await editCheckIn(profile, { goal, level, days: r.plan.pace === j.plan.pace ? null : DAYS_PER_WEEK[r.plan.pace] }));
    }
    setDone(true);
    await refreshProfile();
  };

  if (done) {
    return (
      <Screen nav={false}>
        <Heading size="h1" text="Details saved" highlight="saved" />
        <Text style={type.body} accessibilityLiveRegion="polite">Your plan's start date and streak did not change. Your calorie estimate uses the new numbers.</Text>
        {!phoneSaved && <Text style={[type.body, { color: color.red }]}>This phone could not update your goal and training days, so calories may still use the old ones. Open Settings, Goal and training days, and save again.</Text>}
        <Button label="Done" onPress={leave} />
      </Screen>
    );
  }
  if (!profile || !j || own === undefined) {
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
        goal: own?.answers?.goal ?? profile.goal ?? undefined, level: own?.answers?.level ?? profile.level ?? undefined, sex: profile.sex ?? undefined, pace: j.plan.pace,
        pullupBar: j.plan.equipment.includes('pullup_bar'), weight: str(profile.weight_kg), height: str(profile.height_cm), age: str(profile.age),
      }}
      save={async (form) => (supabase ? saveProfileEdit(supabase, profile, j.plan, form) : { form: 'Backend not configured' })}
      onDone={finish} />
  );
}
