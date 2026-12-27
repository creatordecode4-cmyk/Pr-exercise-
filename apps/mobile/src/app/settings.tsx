// Settings: appearance, notifications, privacy, feedback, account. Every switch saves at once.
import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { BRAND, PUSH_KINDS, PUSH_LABELS, THEME_MODE_LABEL, THEME_MODES, friendlyError } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { Field } from '../components/Field';
import { TextLink } from '../components/TextLink';
import { ErrorNote } from '../components/ErrorNote';
import { useAuth } from '../lib/auth';
import { useThemeMode } from '../lib/theme';
import { enablePush, usePushPrefs } from '../lib/push';
import { APP_VERSION, analyticsOff, setAnalyticsOff, track } from '../lib/telemetry';
import { supabase } from '../lib/supabase';
import { color, space, type } from '../theme';

// [start, end) local hours. Revisit: a free time picker if people ask for other windows.
const QUIET = [{ label: 'Off', s: 0, e: 0 }, { label: '21–07', s: 21, e: 7 }, { label: '22–08', s: 22, e: 8 }, { label: '23–09', s: 23, e: 9 }];

function Row({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: space.md }}>
      <Text style={[type.body, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label}
        trackColor={{ true: color.accent, false: color.off }} thumbColor={color.onFill} />
    </View>
  );
}

/** Purple / Dark / Match phone. Saved on this phone only; nothing is sent. */
function Appearance() {
  const theme = useThemeMode();
  const [note, setNote] = useState<string | null>(null);
  return (
    <GlassCard style={{ gap: space.sm }}>
      <Text style={type.label}>Appearance</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel="Theme">
        {THEME_MODES.map((m) => (
          <Chip key={m} label={THEME_MODE_LABEL[m]} selected={theme.mode === m}
            onPress={() => { void theme.setMode(m).then(setNote); }} />
        ))}
      </View>
      <Text style={type.small}>
        {theme.mode === 'system' ? `Follows your phone: ${theme.name === 'dark' ? 'Dark' : 'Purple'} right now. ` : ''}Saved on this phone only.
      </Text>
      {note && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{note}</Text>}
    </GlassCard>
  );
}

export default function Settings() {
  const { session } = useAuth();
  const push = usePushPrefs(session?.user.id);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [noStats, setNoStats] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [fbNote, setFbNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [del, setDel] = useState<'closed' | 'open' | 'busy'>('closed');
  const [confirm, setConfirm] = useState('');
  const [delError, setDelError] = useState<string | null>(null);

  useEffect(() => { analyticsOff().then(setNoStats); }, []);

  const turnOnPush = async () => {
    setPushNote('Asking…');
    const problem = await enablePush();
    setPushNote(problem ?? 'Notifications are on for this phone.');
  };

  const sendFeedback = async () => {
    const body = feedback.trim();
    if (!body || !supabase) return;
    const { error } = await supabase.rpc('send_feedback', { p_body: body.slice(0, 2000), p_app_version: APP_VERSION });
    setFbNote(error ? { ok: false, text: friendlyError(error) } : { ok: true, text: 'Thanks! We read every message.' });
    if (!error) { setFeedback(''); track('feedback.sent'); }
  };

  const signOut = async () => {
    await supabase?.auth.signOut();
    router.replace('/');
  };

  const deleteAccount = async () => {
    if (!supabase || confirm.trim() !== 'DELETE') return;
    setDel('busy');
    setDelError(null);
    const { error } = await supabase.functions.invoke('delete-account', { body: { confirm: 'DELETE' } });
    if (error) {
      // The function answers with a sentence in { error }; fall back to the generic text.
      const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
      setDel('open');
      setDelError(typeof body?.error === 'string' ? body.error : friendlyError(error));
      return;
    }
    // The account is gone server-side; drop the local session too.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    router.replace('/');
  };

  const p = push.prefs;
  return (
    <Screen>
      <Heading size="h1" text="Settings" highlight="Settings" />

      <Appearance />

      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.label}>Notifications</Text>
        <Button variant="secondary" label="Turn on notifications on this phone" onPress={turnOnPush} />
        {pushNote && <Text style={type.small} accessibilityLiveRegion="polite">{pushNote}</Text>}
        {!p && push.error && <ErrorNote what="load your notification settings" error={push.error} onRetry={push.reload} />}
        {p && PUSH_KINDS.map((k) => <Row key={k} label={PUSH_LABELS[k]} value={p[k]} onChange={(v) => push.save({ [k]: v })} />)}
        {p && (
          <>
            <Text style={[type.body, { marginTop: space.sm }]}>Quiet hours (your time)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {QUIET.map((q) => (
                <Chip key={q.label} label={q.label} selected={p.quiet_start === q.s && p.quiet_end === q.e}
                  onPress={() => push.save({ quiet_start: q.s, quiet_end: q.e })} />
              ))}
            </View>
            <Text style={type.small}>During quiet hours we hold messages until morning. Live invites expire, so those are skipped.</Text>
          </>
        )}
        {p && push.error && <Text style={[type.small, { color: color.red }]}>Not saved: {push.error}</Text>}
      </GlassCard>

      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.label}>Privacy</Text>
        <Row label="Share anonymous usage and crash data" value={!noStats}
          onChange={(v) => { setNoStats(!v); setAnalyticsOff(!v); }} />
        <Text style={type.small}>No name, email or user ID is attached. It helps us fix crashes.</Text>
        <TextLink label="Privacy policy" onPress={() => router.push('/privacy')} style={{ color: color.blue }} />
      </GlassCard>

      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.label}>Feedback</Text>
        <Field label="Tell us what to fix or build" value={feedback} onChangeText={setFeedback} multiline maxLength={2000}
          style={{ minHeight: 96, paddingTop: space.md, textAlignVertical: 'top' }} />
        <Text style={type.small}>Please don't include personal details.</Text>
        <Button label="Send feedback" onPress={sendFeedback} />
        {fbNote && <Text style={[type.small, { color: fbNote.ok ? color.mint : color.red }]} accessibilityLiveRegion="polite">{fbNote.text}</Text>}
      </GlassCard>

      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.label}>Account</Text>
        <Button variant="secondary" label="Edit my details" onPress={() => router.push('/edit-details')} />
        <Button variant="secondary" label="Goal and training days" onPress={() => router.push('/checkin')} />
        {/* No Food tab any more: this keeps meals already logged within reach. */}
        <Button variant="secondary" label="Food log" onPress={() => router.push('/food')} />
        <Button variant="secondary" label="Sign out" onPress={signOut} />
        {del === 'closed' ? (
          <Button variant="secondary" label="Delete account and data" onPress={() => setDel('open')} />
        ) : (
          <View style={{ gap: space.sm }} accessibilityRole="alert">
            <Text style={[type.body, { color: color.red }]}>
              This deletes your account, workouts, ranks, meals, stored food photos, friends and battles (your friends lose
              those battles too). It cannot be undone.
            </Text>
            <Field label='Type DELETE to confirm' value={confirm} onChangeText={setConfirm} autoCapitalize="characters" autoCorrect={false} />
            {delError && <Text style={[type.small, { color: color.red }]}>{delError}</Text>}
            <Button label={del === 'busy' ? 'Deleting…' : 'Delete forever'} onPress={() => del !== 'busy' && deleteAccount()}
              style={{ opacity: confirm.trim() === 'DELETE' ? 1 : 0.5 }} />
            <Button variant="secondary" label="Cancel" onPress={() => { setDel('closed'); setConfirm(''); setDelError(null); }} />
          </View>
        )}
      </GlassCard>

      <Text style={[type.small, { textAlign: 'center' }]}>{BRAND.name} {APP_VERSION}</Text>
    </Screen>
  );
}
