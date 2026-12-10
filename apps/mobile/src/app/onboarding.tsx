import { useState } from 'react';
import { Text, View } from 'react-native';
import { GOALS, LEVELS, parseOnboarding, type OnboardingInput } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { Field } from '../components/Field';
import { Chip } from '../components/Chip';
import { Button } from '../components/Button';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { color, space, type } from '../theme';

const nice = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace('_', ' ');

export default function Onboarding() {
  const { session, refreshProfile } = useAuth();
  const [form, setForm] = useState<OnboardingInput>({ weight: '', height: '', age: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof OnboardingInput | 'form', string>>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof OnboardingInput) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    const parsed = parseOnboarding(form);
    if (!parsed.ok) return setErrors(parsed.errors);
    if (!supabase || !session) return;
    setErrors({});
    setBusy(true);
    const { error } = await supabase
      .from('profiles')
      .update({ ...parsed.value, onboarded_at: new Date().toISOString() })
      .eq('id', session.user.id);
    setBusy(false);
    // Keep what the user typed on failure; never clear the form.
    if (error) return setErrors({ form: `Could not save: ${error.message}` });
    await refreshProfile(); // AuthGate then moves to Home
  }

  const chips = (key: 'goal' | 'level', options: readonly string[]) => (
    <View style={{ gap: space.xs }}>
      <Text style={type.label}>{key === 'goal' ? 'Your goal' : 'Your level'}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {options.map((o) => (
          <Chip key={o} label={nice(o)} selected={form[key] === o} onPress={() => set(key)(o)} />
        ))}
      </View>
      {errors[key] && <Text style={[type.small, { color: color.red }]}>{errors[key]}</Text>}
    </View>
  );

  return (
    <Screen nav={false}>
      <Heading size="h1" text="Day 1 starts now" highlight="now" />
      <Text style={[type.body, { color: color.muted }]}>A few numbers so your plan and calorie goal fit you.</Text>
      {chips('goal', GOALS)}
      {chips('level', LEVELS)}
      <Field label="Weight (kg)" value={form.weight} onChangeText={set('weight')} error={errors.weight} keyboardType="decimal-pad" inputMode="decimal" />
      <Field label="Height (cm)" value={form.height} onChangeText={set('height')} error={errors.height} keyboardType="decimal-pad" inputMode="decimal" />
      <Field label="Age" value={form.age} onChangeText={set('age')} error={errors.age} keyboardType="number-pad" inputMode="numeric" />
      {errors.form && <Text accessibilityLiveRegion="assertive" style={[type.body, { color: color.red }]}>{errors.form}</Text>}
      <Button label={busy ? 'Saving…' : 'Build my plan'} onPress={() => !busy && save()} />
    </Screen>
  );
}
