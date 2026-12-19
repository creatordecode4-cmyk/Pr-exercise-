import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { AGE_GATE_TEXT, MIN_AGE } from '@pr/core';
import { TextLink } from '../components/TextLink';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { Field } from '../components/Field';
import { Button } from '../components/Button';
import { GlassCard } from '../components/GlassCard';
import { supabase } from '../lib/supabase';
import { signInWithGoogle, useAuth } from '../lib/auth';
import { color, font, glass, radius, space, touch, type } from '../theme';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignUp() {
  const { status } = useAuth();
  const [mode, setMode] = useState<'signUp' | 'signIn'>('signUp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Age gate: asked here, checked again in onboarding (age field) and by the database (age >= 16).
  const [oldEnough, setOldEnough] = useState(false);
  const gate = () => {
    if (mode === 'signUp' && !oldEnough) { setErrors({ form: AGE_GATE_TEXT }); return false; }
    return true;
  };

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setInfo(null);
    try {
      await fn();
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : 'Something went wrong' });
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    const e = email.trim().toLowerCase();
    const next = {
      email: EMAIL.test(e) ? undefined : 'Enter a valid email',
      password: password.length >= 8 ? undefined : 'At least 8 characters',
    };
    setErrors(next);
    if (next.email || next.password || !supabase || !gate()) return;
    const auth = supabase.auth;
    run(async () => {
      if (mode === 'signIn') {
        const { error } = await auth.signInWithPassword({ email: e, password });
        if (error) throw error;
        return; // AuthGate routes on the new session
      }
      const { data, error } = await auth.signUp({ email: e, password });
      if (error) throw error;
      // With "Confirm email" on (Supabase default) there is no session until the link is clicked.
      if (!data.session) setInfo('Check your inbox to confirm your email, then sign in.');
    });
  }

  return (
    <Screen nav={false}>
      <Heading size="h1" text={mode === 'signUp' ? 'Create your account' : 'Welcome back'} highlight={mode === 'signUp' ? 'account' : 'back'} />

      {status === 'unconfigured' && (
        <GlassCard style={{ borderColor: color.red }}>
          <Text style={type.body}>
            Backend not configured. Copy apps/mobile/.env.example to apps/mobile/.env and add your Supabase URL and anon key.
          </Text>
        </GlassCard>
      )}

      {mode === 'signUp' && (
        // One tap: the whole row is the checkbox (large target). Same rule and wording as before.
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: oldEnough }}
          aria-checked={oldEnough}
          accessibilityLabel={`I am ${MIN_AGE} or older`}
          accessibilityHint={`PR Exercise is for people ${MIN_AGE} and older`}
          onPress={() => { setOldEnough(!oldEnough); if (errors.form === AGE_GATE_TEXT) setErrors({}); }}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch + 16,
            paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1.5,
            borderColor: oldEnough ? color.accent : glass.border, backgroundColor: pressed ? 'rgba(255,255,255,0.06)' : glass.fill })}
        >
          <Ionicons name={oldEnough ? 'checkbox' : 'square-outline'} size={28} color={oldEnough ? color.accent : color.muted} />
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { fontFamily: font.bodyBold }]}>I am {MIN_AGE} or older</Text>
            <Text style={type.small}>Tap to confirm. PR Exercise is for people {MIN_AGE} and older.</Text>
          </View>
        </Pressable>
      )}
      <TextLink label="How we use your data (privacy policy)" onPress={() => router.push('/privacy')} style={{ color: color.blue }} />

      <Button
        variant="secondary"
        label="Continue with Google"
        icon={<Ionicons name="logo-google" size={18} color={color.text} />}
        onPress={() => !busy && gate() && run(signInWithGoogle)}
      />
      <Text style={[type.small, { textAlign: 'center' }]}>or with email</Text>

      <Field label="Email" value={email} onChangeText={setEmail} error={errors.email}
        autoCapitalize="none" autoComplete="email" keyboardType="email-address" inputMode="email" />
      <Field label="Password" value={password} onChangeText={setPassword} error={errors.password}
        secureTextEntry autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'} onSubmitEditing={submit} />

      {errors.form && <Text accessibilityLiveRegion="assertive" style={[type.body, { color: color.red }]}>{errors.form}</Text>}
      {info && <Text accessibilityLiveRegion="polite" style={[type.body, { color: color.mint }]}>{info}</Text>}

      <Button label={busy ? 'Please wait…' : mode === 'signUp' ? 'Create account' : 'Sign in'} onPress={() => !busy && submit()} />

      <View style={{ alignItems: 'center' }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => { setMode(mode === 'signUp' ? 'signIn' : 'signUp'); setErrors({}); setInfo(null); }}
          style={{ minHeight: touch, justifyContent: 'center', paddingHorizontal: space.lg }}
        >
          <Text style={[type.body, { color: color.blue }]}>
            {mode === 'signUp' ? 'I already have an account' : 'New here? Create an account'}
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}
