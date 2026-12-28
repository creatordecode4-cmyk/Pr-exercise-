import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import {
  dailyTargets, DAYS_PER_WEEK, LEVEL_NOTE, localToday, NEW_USER_FORM, nextWorkout, NOT_MEDICAL_ADVICE, parseOnboarding, PLAN_LEVEL_NAME, planDay, scheduledDay, WEEKDAY_NAMES,
  type LevelState, type OnboardingInput, type Targets,
} from '@pr/core';
import { saveOnboarding } from '@pr/data';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { ErrorNote } from '../components/ErrorNote';
import { DetailsWizard } from '../components/DetailsWizard';
import { TodayList } from '../components/TodayList';
import { loadPractice } from '../lib/practice';
import { keepAnswers } from '../lib/checkin';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { color, space, type } from '../theme';

type Summary = { state: LevelState; targets: Targets };

export default function Onboarding() {
  const { session, profile, profileError, refreshProfile } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  // Questions only for a profile we have read that never finished them. Not loaded: we can't know if this account is
  // new, and saving would restart an old account's plan. Finished: AuthGate is moving to Home.
  if (!profile || profile.onboarded_at) {
    return (
      <Screen nav={false}>
        {!profile && profileError ? <ErrorNote what="load your profile" error={profileError} onRetry={refreshProfile} />
          : <ActivityIndicator color={color.accent} accessibilityLabel="Loading your profile" />}
      </Screen>
    );
  }
  if (summary) return <PlanSummary {...summary} onDone={refreshProfile /* now onboarded: AuthGate moves to Home */} />;

  // Saved on the server. The profile is only re-read when the user leaves the summary.
  const showPlan = async (form: OnboardingInput) => {
    const r = parseOnboarding(form);
    if (!r.ok) return refreshProfile();
    const { weight_kg, height_cm, age, sex, goal, level } = r.value;
    // Goal and level are on the account now; the training days join them (or wait on this phone).
    await keepAnswers(profile.id, { goal, level, days: DAYS_PER_WEEK[r.plan.pace], targetKg: null });
    setSummary({
      state: (await loadPractice()).progress.current,
      targets: dailyTargets({ weightKg: weight_kg, heightCm: height_cm, age, sex, goal, pace: r.plan.pace }),
    });
  };
  return (
    <DetailsWizard submit="Build my plan" intro="Eight short questions, then your plan."
      initial={NEW_USER_FORM}
      save={async (form) => (supabase && session ? saveOnboarding(supabase, session.user.id, form) : { form: 'You are signed out. Sign in again.' })}
      onDone={showPlan} />
  );
}

function PlanSummary({ state, targets, onDone }: Summary & { onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  // Today's workout, or on a rest day the first one coming up.
  const today = localToday(), next = nextWorkout(today), no = scheduledDay(today);
  const day = planDay(state.level, no ?? next.day);
  return (
    <Screen nav={false}>
      <View style={{ gap: space.xs }}>
        <Text style={type.label} accessibilityLiveRegion="polite">Saved</Text>
        <Heading size="h1" text="Your plan is ready" highlight="plan" />
      </View>
      <GlassCard style={{ gap: space.xs }}>
        <Text style={type.label}>Workout Plan level</Text>
        <Text style={type.h2}>{PLAN_LEVEL_NAME[state.level]}</Text>
        <Text style={type.small}>{LEVEL_NOTE}</Text>
      </GlassCard>
      <GlassCard style={{ gap: space.md }}>
        <View style={{ gap: 2 }}>
          <Text style={type.label}>{no ? `Today · ${WEEKDAY_NAMES[no - 1]}` : `Today is a rest day · First workout ${next.name}`}</Text>
          <Text style={type.h2} accessibilityRole="header">{day.title}</Text>
        </View>
        <TodayList day={day} />
      </GlassCard>
      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.label}>Every day (estimate)</Text>
        <View style={{ flexDirection: 'row', gap: space.lg }}>
          <Amount label="Calories" value={`${targets.kcal.toLocaleString('en-US')} kcal`} />
          <Amount label="Protein" value={`${targets.proteinG} g`} />
        </View>
        {targets.warnings.map((w) => <Text key={w} style={[type.small, { color: color.accent }]}>{w}</Text>)}
        <Text style={type.small}>{NOT_MEDICAL_ADVICE}</Text>
      </GlassCard>
      <Button big label={busy ? 'Opening…' : 'Go to Home'} onPress={busy ? undefined : async () => { setBusy(true); await onDone(); setBusy(false); }} />
    </Screen>
  );
}

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={{ flex: 1 }}>
      <Text style={type.small}>{label}</Text>
      <Text style={[type.number, { fontSize: 24 }]}>{value}</Text>
    </View>
  );
}
