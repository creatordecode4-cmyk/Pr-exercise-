'use client';
// Web onboarding: same fields, validation (packages/core/profile.ts) and save (@pr/data saveOnboarding) as the phone app.
// Shown by <Shell> while profiles.onboarded_at is null.
import { useState } from 'react';
import {
  DAYS_PER_WEEK, GOALS, GOAL_LABELS, LEVELS, NOT_MEDICAL_ADVICE, PACES, SEXES, type Goal, type OnboardingInput,
} from '@pr/core';
import { saveOnboarding, type OnboardingErrors } from '@pr/data';
import { db, friendly } from '../lib/db';
import { useOnline } from '../lib/hooks';

type Choice = 'goal' | 'level' | 'pace' | 'sex';
type Num = 'weight' | 'height' | 'age';

const nice = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace('_', ' ');
const SEX_LABELS: Record<string, string> = { male: 'Male', female: 'Female', unspecified: 'Prefer not to say' };
const LABELS: Record<Choice, (o: string) => string> = {
  goal: (o) => GOAL_LABELS[o as Goal],
  level: nice,
  sex: (o) => SEX_LABELS[o],
  pace: (o) => `${nice(o)} · ${DAYS_PER_WEEK[o as keyof typeof DAYS_PER_WEEK]} days/week`,
};
const TITLES: Record<Choice, string> = { goal: 'Your goal', level: 'Your level', sex: 'Sex (only for the calorie estimate)', pace: 'Your pace' };
const OPTIONS: Record<Choice, readonly string[]> = { goal: GOALS, level: LEVELS, pace: PACES, sex: SEXES };
const NUMS: { key: Num; label: string; mode: 'decimal' | 'numeric'; hint: string }[] = [
  { key: 'weight', label: 'Weight (kg)', mode: 'decimal', hint: '25 to 350' },
  { key: 'height', label: 'Height (cm)', mode: 'decimal', hint: '100 to 250' },
  { key: 'age', label: 'Age', mode: 'numeric', hint: '16 or older' },
];
const big = { minHeight: 48, padding: '0 16px' }; // larger than the 44px minimum: thumbs on a phone

export function Onboarding({ userId, onDone }: { userId: string; onDone: () => void }) {
  const online = useOnline();
  const [form, setForm] = useState<OnboardingInput>({ weight: '', height: '', age: '', pace: 'steady', pullupBar: false });
  const [errors, setErrors] = useState<OnboardingErrors>({});
  const [busy, setBusy] = useState(false);

  async function save() {
    const c = db();
    if (!c || busy) return;
    setBusy(true);
    try {
      const errs = await saveOnboarding(c, userId, form);
      setErrors(errs ?? {});
      if (!errs) onDone(); // Shell reloads the profile and shows the dashboard
      // After React paints the errors: focus the first problem in page order (a choice group's first button, or a field).
      else requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-invalid] button, [aria-invalid="true"], #onb-form-error')?.focus());
    } catch (e) {
      setErrors({ form: friendly(e, navigator.onLine) }); // keep what the user typed
    } finally {
      setBusy(false);
    }
  }

  const chips = (key: Choice) => (
    <fieldset key={key} className="stack" style={{ gap: 8, border: 0, padding: 0, margin: 0 }} data-invalid={errors[key] ? '' : undefined}
      aria-describedby={errors[key] ? `onb-${key}-err` : undefined}>
      <legend className="label" style={{ marginBottom: 8 }}>{TITLES[key]}</legend>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {OPTIONS[key].map((o) => (
          <button key={o} type="button" aria-pressed={form[key] === o} style={big} onClick={() => setForm((f) => ({ ...f, [key]: o }))}>
            {LABELS[key](o)}
          </button>
        ))}
      </div>
      {errors[key] && <span id={`onb-${key}-err`} style={{ color: 'var(--red)', fontSize: 14 }}>{errors[key]}</span>}
    </fieldset>
  );

  return (
    <form className="card stack" style={{ maxWidth: 560, gap: 20 }} noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="stack" style={{ gap: 6 }}>
        <h1 style={{ margin: 0 }}>Your <em className="serif">pace</em> starts now</h1>
        <p className="muted" style={{ margin: 0 }}>No countdown, no deadline. Your plan adapts every week to how it actually went.</p>
      </div>
      {chips('goal')}
      {chips('level')}
      {chips('pace')}
      <fieldset className="stack" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
        <legend className="label" style={{ marginBottom: 8 }}>Equipment</legend>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button type="button" aria-pressed={!form.pullupBar} style={big} onClick={() => setForm((f) => ({ ...f, pullupBar: false }))}>None (bodyweight)</button>
          <button type="button" aria-pressed={!!form.pullupBar} style={big} onClick={() => setForm((f) => ({ ...f, pullupBar: true }))}>Pull-up bar</button>
        </div>
      </fieldset>
      {chips('sex')}
      {NUMS.map(({ key, label, mode, hint }) => (
        <label key={key} className="stack" style={{ gap: 4 }}>
          <span className="label">{label}</span>
          <input
            inputMode={mode} autoComplete="off" value={form[key]} style={{ minHeight: 48, fontSize: 16 /* no iOS zoom */ }}
            aria-invalid={errors[key] ? true : undefined} aria-describedby={`onb-${key}-hint${errors[key] ? ` onb-${key}-err` : ''}`}
            onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          />
          <span id={`onb-${key}-hint`} className="muted" style={{ fontSize: 13 }}>{hint}</span>
          {errors[key] && <span id={`onb-${key}-err`} style={{ color: 'var(--red)', fontSize: 14 }}>{errors[key]}</span>}
        </label>
      ))}
      <p className="muted" style={{ fontSize: 13, margin: 0 }}>{NOT_MEDICAL_ADVICE}</p>
      {errors.form && <div id="onb-form-error" className="err" role="alert" tabIndex={-1}>{errors.form}</div>}
      <button className="primary" type="submit" disabled={busy || !online} style={{ minHeight: 52 }}>
        {busy ? 'Saving…' : online ? 'Build my plan' : 'You’re offline'}
      </button>
    </form>
  );
}
