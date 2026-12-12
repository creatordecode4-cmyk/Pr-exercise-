import { useState } from 'react';
import { Text, View } from 'react-native';
import {
  DAYS_PER_WEEK, GOALS, SEXES, GOAL_LABELS, LEVELS, NOT_MEDICAL_ADVICE, PACES, type Goal, type OnboardingInput,
} from '@pr/core';
import { saveOnboarding, type OnboardingErrors } from '@pr/data';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { Field } from '../components/Field';
import { Chip } from '../components/Chip';
import { Button } from '../components/Button';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { color, space, type } from '../theme';

const nice = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace('_', ' ');
const SEX_LABELS: Record<string, string> = { male: 'Male', female: 'Female', unspecified: 'Prefer not to say' };
const LABELS = {
  goal: (o: string) => GOAL_LABELS[o as Goal],
  level: nice,
  sex: (o: string) => SEX_LABELS[o],
  pace: (o: string) => `${nice(o)} · ${DAYS_PER_WEEK[o as keyof typeof DAYS_PER_WEEK]} days/week`,
};
const TITLES = { goal: 'Your goal', level: 'Your level', sex: 'Sex (only for the calorie estimate)', pace: 'Your pace' };

export default function Onboarding() {
  const { session, refreshProfile } = useAuth();
  const [form, setForm] = useState<OnboardingInput>({ weight: '', height: '', age: '', pace: 'steady', pullupBar: false });
  const [errors, setErrors] = useState<OnboardingErrors>({});
  const [busy, setBusy] = useState(false);
  const set = (k: 'goal' | 'level' | 'sex' | 'pace' | 'weight' | 'height' | 'age') => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    if (!supabase || !session) return;
    setBusy(true);
    const errs = await saveOnboarding(supabase, session.user.id, form); // same call as the web app
    setBusy(false);
    // Keep what the user typed on failure; never clear the form.
    if (errs) return setErrors(errs);
    setErrors({});
    await refreshProfile(); // AuthGate then moves to Home
  }

  const chips = (key: 'goal' | 'level' | 'sex' | 'pace', options: readonly string[]) => (
    <View style={{ gap: space.xs }}>
      <Text style={type.label}>{TITLES[key]}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {options.map((o) => (
          <Chip key={o} label={LABELS[key](o)} selected={form[key] === o} onPress={() => set(key)(o)} />
        ))}
      </View>
      {errors[key] && <Text style={[type.small, { color: color.red }]}>{errors[key]}</Text>}
    </View>
  );

  return (
    <Screen nav={false}>
      <Heading size="h1" text="Your pace starts now" highlight="pace" />
      <Text style={[type.body, { color: color.muted }]}>No countdown, no deadline. Your plan adapts every week to how it actually went.</Text>
      {chips('goal', GOALS)}
      {chips('level', LEVELS)}
      {chips('pace', PACES)}
      <View style={{ gap: space.xs }}>
        <Text style={type.label}>Equipment</Text>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Chip label="None (bodyweight)" selected={!form.pullupBar} onPress={() => setForm((f) => ({ ...f, pullupBar: false }))} />
          <Chip label="Pull-up bar" selected={!!form.pullupBar} onPress={() => setForm((f) => ({ ...f, pullupBar: true }))} />
        </View>
      </View>
      {chips('sex', SEXES)}
      <Field label="Weight (kg)" value={form.weight} onChangeText={set('weight')} error={errors.weight} keyboardType="decimal-pad" inputMode="decimal" />
      <Field label="Height (cm)" value={form.height} onChangeText={set('height')} error={errors.height} keyboardType="decimal-pad" inputMode="decimal" />
      <Field label="Age" value={form.age} onChangeText={set('age')} error={errors.age} keyboardType="number-pad" inputMode="numeric" />
      <Text style={type.small}>{NOT_MEDICAL_ADVICE}</Text>
      {errors.form && <Text accessibilityLiveRegion="assertive" style={[type.body, { color: color.red }]}>{errors.form}</Text>}
      <Button label={busy ? 'Saving…' : 'Build my plan'} onPress={() => !busy && save()} />
    </Screen>
  );
}
