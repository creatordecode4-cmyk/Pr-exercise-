// The check-in: goal, target weight (adults), level, training days. Asked once to an account that has no goal or level yet
// (Home opens it), and open any time from Settings. Saved to the account; the target weight stays on this phone.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { router } from 'expo-router';
import {
  checkInSteps, friendlyError, GOAL_LABELS, GOALS, isPlanLevel, LEVEL_LABELS, LEVELS, mayHaveTarget, NO_REST_DAY, parseTarget, PLAN_LEVEL_NAME, REST_DAY_TIP, savedNote,
  targetLine, TRAINING_DAYS, UNDER_18_NO_CUT, type CheckIn, type Goal, type Profile,
} from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { QuestionScreen } from '../components/QuestionScreen';
import { loadCheckIn, saveCheckIn, skipCheckIn } from '../lib/checkin';
import { loadPractice, openAtLevel } from '../lib/practice';
import { useAuth } from '../lib/auth';
import { color, space, type } from '../theme';

type Form = { goal: Goal | null; target: string; level: CheckIn['level']; days: number | null };
const home = () => router.replace('/home');
const CANT_SAVE = 'This phone could not save it. Free some space and try again.';

export default function CheckInScreen() {
  const { profile, refreshProfile } = useAuth();
  const [start, setStart] = useState<{ form: Form; first: boolean } | null>(null);
  useEffect(() => {
    if (!profile) return;
    let live = true;
    void (async () => {
      const [rec, practice] = await Promise.all([loadCheckIn(profile), loadPractice(isPlanLevel(profile.level) ? profile.level : undefined)]);
      const a = rec.answers;
      const goal = a?.goal ?? GOALS.find((g) => g === profile.goal) ?? null;
      // Level: the one Train is on now, so "Next" never moves anyone by surprise.
      if (live) setStart((s) => s ?? { first: rec.ask, form: { goal, target: a?.targetKg ? String(a.targetKg) : '', level: practice.progress.current.level, days: a?.days ?? null } });
    })();
    return () => { live = false; };
  }, [profile]);
  if (!profile || !start) return <Screen nav={false}><ActivityIndicator color={color.accent} accessibilityLabel="Loading your answers" /></Screen>;
  return <Questions profile={profile} onSaved={refreshProfile} {...start} />;
}

function Questions({ profile, form: initial, first, onSaved }: { profile: Profile; form: Form; first: boolean; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState(initial);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ a: CheckIn; note: string } | null>(null);
  const steps = checkInSteps(profile);
  const key = steps[step];
  const last = step === steps.length - 1;
  const set = (p: Partial<Form>) => { setForm((f) => ({ ...f, ...p })); setError(null); };
  const goTo = (i: number) => { setStep(i); setError(null); };

  if (done) return <Saved {...done} profile={profile} />;

  const next = async () => {
    if (busy) return;
    const { goal, days, level } = form;
    if (!goal) return setError('Pick a goal');
    const t = steps.includes('target') ? parseTarget(form.target, goal, profile) : null;
    if (key === 'target' && t && !t.ok) return setError(t.error);
    if (!last) return goTo(step + 1);
    if (!days) return setError('Pick your training days');
    if (t && !t.ok) { goTo(steps.indexOf('target')); return setError(t.error); }
    setBusy(true);
    const answers: CheckIn = { goal, days, level, targetKg: t?.ok ? t.kg : null };
    try {
      const r = await saveCheckIn(profile.id, answers);
      const note = savedNote(r.to, r.phone, answers);
      if (!(await openAtLevel(level)).saved) setError(CANT_SAVE);
      else if (note.ok) setDone({ a: answers, note: note.text });
      else setError(note.text);
      await onSaved(); // the profile the app holds must have the new goal and level
    } catch (e) {
      setError(`Not saved: ${friendlyError(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const skip = async () => { if (busy) return; setBusy(true); await skipCheckIn(profile.id); home(); };

  const common = {
    step, total: steps.length, error, busy, onNext: () => void next(), nextLabel: busy ? 'Saving…' : last ? 'Save' : 'Next',
    onBack: step > 0 ? () => goTo(step - 1) : first ? undefined : () => (router.canGoBack() ? router.back() : home()),
  };
  switch (key) {
    case 'goal': return (
      <QuestionScreen {...common} title="What is your goal now?" highlight="goal"
        intro={first ? `${steps.length} quick questions, asked once and saved to your account.` : 'Saved to your account.'}
        warning={form.goal === 'lose_fat' && !mayHaveTarget(profile) && typeof profile.age === 'number' ? UNDER_18_NO_CUT : null}
        choices={GOALS.map((g) => ({ label: GOAL_LABELS[g], on: form.goal === g, pick: () => set({ goal: g, ...(g !== form.goal ? { target: '' } : {}) }) }))}>
        {first && <Button variant="secondary" label="Skip these questions" onPress={() => void skip()} />}
        {first && <Text style={type.small}>You can answer them later in Settings.</Text>}
      </QuestionScreen>
    );
    case 'target': return (
      <QuestionScreen {...common} title="What is your target weight?" highlight="target" note={`Your weight in the app: ${profile.weight_kg} kg. The target stays on this phone only.`}
        input={{ label: 'Target weight (kg)', decimal: true, value: form.target, onChange: (target) => set({ target }) }} />
    );
    case 'level': return (
      <QuestionScreen {...common} title="What is your level?" highlight="level" note="Workout Plan opens at this level. Your place in the other levels is kept."
        choices={LEVELS.map((l) => ({ label: LEVEL_LABELS[l], on: form.level === l, pick: () => set({ level: l }) }))} />
    );
    case 'days': return (
      <QuestionScreen {...common} title="How many days a week will you train?" highlight="days" note={REST_DAY_TIP} warning={form.days === 7 ? NO_REST_DAY : null}
        choices={TRAINING_DAYS.map((d) => ({ label: d === 7 ? '7 days (no rest day)' : `${d} days`, on: form.days === d, pick: () => set({ days: d }) }))} />
    );
  }
}

function Saved({ a, note, profile }: { a: CheckIn; note: string; profile: Profile }) {
  const target = targetLine(a, profile.weight_kg);
  const young = !mayHaveTarget(profile) && typeof profile.age === 'number';
  return (
    <Screen nav={false}>
      <Text style={type.label} accessibilityLiveRegion="polite">Saved</Text>
      <Heading size="h1" text="You are all set" highlight="set" />
      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.body}>Goal: {GOAL_LABELS[a.goal]}</Text>
        {target && <Text style={type.body}>{target}</Text>}
        <Text style={type.body}>Level: {PLAN_LEVEL_NAME[a.level]}</Text>
        <Text style={type.body}>Training: {a.days} days a week</Text>
      </GlassCard>
      {young && a.goal === 'lose_fat' && <Text style={[type.body, { color: color.accent }]}>{UNDER_18_NO_CUT}</Text>}
      <Text style={type.small}>{a.days === 7 ? NO_REST_DAY : REST_DAY_TIP}</Text>
      <Text style={type.small}>{note}</Text>
      <Text style={type.small}>Your calorie estimate now uses your goal and training days. Change the answers any time in Settings.</Text>
      <Button big label="Go to Home" onPress={home} />
    </Screen>
  );
}
