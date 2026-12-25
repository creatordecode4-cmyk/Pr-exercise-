// Goal, level, pace, equipment, body stats: one question per screen with a progress bar.
// Used by onboarding (new plan) and Settings > Edit my details (keeps the plan). Same rules as the web form (@pr/core).
import { useEffect, useState } from 'react';
import { BackHandler, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  DAYS_PER_WEEK, GOALS, GOAL_LABELS, LEVELS, LEVEL_LABELS, NOT_MEDICAL_ADVICE, ONBOARDING_STEPS, PACES, SEXES, stepError,
  type OnboardingInput, type OnboardingStep,
} from '@pr/core';
import type { OnboardingErrors } from '@pr/data';
import { Screen } from './Screen';
import { Heading } from './Heading';
import { Field } from './Field';
import { Button } from './Button';
import { ProgressBar } from './ProgressBar';
import { color, font, glass, radius, space, touch, type } from '../theme';

const nice = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type Option = { label: string; on: Partial<OnboardingInput> };
type Question = { title: string; highlight: string; note?: string } & (
  | { options: Option[] }
  | { field: 'weight' | 'height' | 'age'; label: string; decimal: boolean });

const QUESTIONS: Record<OnboardingStep, Question> = {
  goal: { title: 'What is your goal?', highlight: 'goal', options: GOALS.map((g) => ({ label: GOAL_LABELS[g], on: { goal: g } })) },
  level: { title: 'What is your level?', highlight: 'level', options: LEVELS.map((l) => ({ label: LEVEL_LABELS[l], on: { level: l } })) },
  pace: { title: 'Pick your pace', highlight: 'pace', note: 'No countdown, no deadline. You can change it any time.',
    options: PACES.map((p) => ({ label: `${nice(p)} · ${DAYS_PER_WEEK[p]} days/week`, on: { pace: p } })) },
  pullupBar: { title: 'What equipment do you have?', highlight: 'equipment',
    options: [{ label: 'None (bodyweight)', on: { pullupBar: false } }, { label: 'Pull-up bar', on: { pullupBar: true } }] },
  sex: { title: 'What is your sex?', highlight: 'sex', note: 'Only used for the calorie estimate.',
    options: SEXES.map((s) => ({ label: s === 'unspecified' ? 'Prefer not to say' : nice(s), on: { sex: s } })) },
  weight: { title: 'What is your weight?', highlight: 'weight', field: 'weight', label: 'Weight (kg)', decimal: true },
  height: { title: 'What is your height?', highlight: 'height', field: 'height', label: 'Height (cm)', decimal: true },
  age: { title: 'How old are you?', highlight: 'old', field: 'age', label: 'Age', decimal: false },
};
const LAST = ONBOARDING_STEPS.length - 1;

export function DetailsWizard({ initial, submit, intro, save, onDone, onExit }: {
  initial: OnboardingInput;
  /** Label of the last button. */
  submit: string;
  /** One line above the first question. */
  intro: string;
  save: (form: OnboardingInput) => Promise<OnboardingErrors | null>;
  /** Called once the server saved these answers. */
  onDone: (form: OnboardingInput) => Promise<void> | void;
  /** Back on the first question; left out = no way back there. */
  onExit?: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = ONBOARDING_STEPS[step];
  const q = QUESTIONS[key];
  const goTo = (i: number, message: string | null = null) => { setStep(i); setError(message); };
  const back = step > 0 ? () => goTo(step - 1) : onExit;

  // Android's back button: the previous question, not out of the form.
  useEffect(() => {
    if (step === 0 || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!busy) goTo(step - 1); return true; });
    return () => sub.remove();
  }, [step, busy]);

  const next = async () => {
    if (busy) return;
    const problem = stepError(form, key);
    if (problem) return setError(problem);
    if (step < LAST) return goTo(step + 1);
    setBusy(true);
    setError(null);
    try {
      const errs = await save(form);
      if (errs) {
        // A wrong answer: back to that question. Anything else (network, server): stay here, nothing typed is lost.
        const at = ONBOARDING_STEPS.findIndex((k) => errs[k]);
        if (at >= 0) goTo(at, errs[ONBOARDING_STEPS[at]]);
        else setError(errs.form ?? 'Could not save. Try again.');
      } else await onDone(form);
    } catch (e) {
      setError(`Could not save: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen nav={false}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touch }}>
        {back && (
          <Pressable onPress={() => !busy && back()} accessibilityRole="button" accessibilityLabel="Back"
            style={{ minWidth: touch, minHeight: touch, justifyContent: 'center' }}>
            <Ionicons name="chevron-back" size={24} color={color.text} />
          </Pressable>
        )}
        <Text style={type.label} accessibilityLiveRegion="polite">Question {step + 1} of {LAST + 1}</Text>
      </View>
      <ProgressBar value={step + 1} max={LAST + 1} label={`Question ${step + 1} of ${LAST + 1}`} />
      {step === 0 && <Text style={[type.body, { color: color.muted }]}>{intro}</Text>}
      <Heading size="h1" text={q.title} highlight={q.highlight} />
      {q.note && <Text style={type.small}>{q.note}</Text>}

      {'options' in q ? (
        <View style={{ gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={q.title}>
          {q.options.map((o) => {
            const on = form[key] === o.on[key];
            return (
              <Pressable key={o.label} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={o.label}
                onPress={() => { setForm((f) => ({ ...f, ...o.on })); setError(null); }}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch + 12,
                  paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1.5,
                  borderColor: on ? color.accent : glass.border, backgroundColor: pressed ? color.track : glass.fill })}>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? color.accent : color.muted} />
                <Text style={[type.body, { flex: 1, fontFamily: on ? font.bodyBold : font.body }]}>{o.label}</Text>
              </Pressable>
            );
          })}
          {error && <Text accessibilityLiveRegion="assertive" style={[type.body, { color: color.red }]}>{error}</Text>}
        </View>
      ) : (
        <Field key={key} label={q.label} value={form[q.field]} error={error ?? undefined} autoFocus
          onChangeText={(v) => { setForm((f) => ({ ...f, [q.field]: v })); setError(null); }}
          keyboardType={q.decimal ? 'decimal-pad' : 'number-pad'} inputMode={q.decimal ? 'decimal' : 'numeric'} onSubmitEditing={() => void next()} />
      )}

      <Button label={busy ? 'Saving…' : step === LAST ? submit : 'Next'} onPress={() => void next()} />
      {step === LAST && <Text style={type.small}>{NOT_MEDICAL_ADVICE}</Text>}
    </Screen>
  );
}
