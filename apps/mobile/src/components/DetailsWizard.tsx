// Goal, level, pace, equipment, body stats: one question per screen with a progress bar.
// Used by onboarding (new plan) and Settings > Edit my details (keeps the plan). Same rules as the web form (@pr/core).
import { useState } from 'react';
import { Text } from 'react-native';
import {
  DAYS_PER_WEEK, GOALS, GOAL_LABELS, LEVELS, LEVEL_LABELS, LEVEL_NOTE, NOT_MEDICAL_ADVICE, ONBOARDING_STEPS, PACES, SEXES, stepError,
  type OnboardingInput, type OnboardingStep,
} from '@pr/core';
import type { OnboardingErrors } from '@pr/data';
import { QuestionScreen } from './QuestionScreen';
import { type } from '../theme';

const nice = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type Option = { label: string; on: Partial<OnboardingInput> };
type Question = { title: string; highlight: string; note?: string } & (
  | { options: Option[] }
  | { field: 'weight' | 'height' | 'age'; label: string; decimal: boolean });

const QUESTIONS: Record<OnboardingStep, Question> = {
  goal: { title: 'What is your goal?', highlight: 'goal', options: GOALS.map((g) => ({ label: GOAL_LABELS[g], on: { goal: g } })) },
  level: { title: 'What is your level?', highlight: 'level', note: LEVEL_NOTE, options: LEVELS.map((l) => ({ label: LEVEL_LABELS[l], on: { level: l } })) },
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
    <QuestionScreen step={step} total={LAST + 1} title={q.title} highlight={q.highlight} note={q.note} intro={step === 0 ? intro : undefined}
      error={error} busy={busy} onNext={() => void next()} nextLabel={busy ? 'Saving…' : step === LAST ? submit : 'Next'}
      onBack={step > 0 ? () => goTo(step - 1) : onExit}
      choices={'options' in q ? q.options.map((o) => ({ label: o.label, on: form[key] === o.on[key], pick: () => { setForm((f) => ({ ...f, ...o.on })); setError(null); } })) : undefined}
      input={'field' in q ? { label: q.label, decimal: q.decimal, value: form[q.field], onChange: (v) => { setForm((f) => ({ ...f, [q.field]: v })); setError(null); } } : undefined}>
      {step === LAST && <Text style={type.small}>{NOT_MEDICAL_ADVICE}</Text>}
    </QuestionScreen>
  );
}
