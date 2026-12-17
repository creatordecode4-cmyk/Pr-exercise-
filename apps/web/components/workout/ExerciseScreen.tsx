'use client';
// Exercise detail: how-to, cues and a manual log. The camera referee (and the camera notes) only show with ?debug=1:
// solo workouts never open the camera; it is kept for ranked matches (wired in a later PR).
// Manual sets are unverified: saved on this device only, never sent as reps, no XP.
import { findExercise, parseManualAmount, referee, SAFETY_NOTE, UNDER_18_NOTE, type CatalogExercise } from '@pr/core';
import Link from 'next/link';
import { useState } from 'react';
import { CameraTag } from './CameraTag';
import { addManual, listManual, type ManualSet } from '../../lib/referee/feedback';
import { exerciseForPage, saveVariant, VARIANT_EXERCISE, variantOf, type PushupVariant } from '../../lib/referee/variant';
import { useMe } from '../../lib/session';
import { Shell } from '../Shell';
import { CameraReferee } from './CameraReferee';

const EQUIP = { none: 'No equipment', bar: 'A pull-up bar or sturdy low bar', chair: 'A sturdy chair or bench' } as const;

function ManualLog({ ex }: { ex: CatalogExercise }) {
  const [raw, setRaw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Shell renders this only on the client, after sign-in, so localStorage is there on the first render.
  const [list, setList] = useState<ManualSet[]>(() => listManual(localStorage, ex.id));
  const unit = ex.unit;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = parseManualAmount(raw, unit);
    if (!r.ok) { setError(r.error); setDone(null); return; }
    addManual(localStorage, { exerciseId: ex.id, amount: r.value, unit, at: new Date().toISOString() });
    setList(listManual(localStorage, ex.id));
    setError(null); setRaw('');
    setDone(`Logged ${r.value} ${unit === 'reps' ? 'reps' : 'seconds'} on this device (not verified).`);
  };
  return (
    <section className="card stack" aria-labelledby="manual-title">
      <h2 id="manual-title" style={{ margin: 0 }}>Log a set by hand</h2>
      <p className="muted small" style={{ margin: 0 }}>Not verified by the camera, so it’s saved on this device only and earns no XP.</p>
      <form className="stack" onSubmit={submit} noValidate style={{ gap: 8 }}>
        <label htmlFor="amount">{unit === 'reps' ? 'Reps done' : 'Seconds held'}</label>
        <input id="amount" inputMode="numeric" autoComplete="off" value={raw} onChange={(e) => setRaw(e.target.value)}
          aria-invalid={!!error} aria-describedby={error ? 'amount-err' : undefined} />
        {error && <p id="amount-err" className="field-err" role="alert" style={{ margin: 0 }}>{error}</p>}
        <button type="submit">Log set</button>
      </form>
      {done && <p role="status" style={{ margin: 0 }}>{done}</p>}
      {list.length > 0 && (
        <ul className="stack small muted" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 4 }} aria-label="Your recent hand-logged sets">
          {list.slice(0, 5).map((m, i) => (
            <li key={i}>{new Date(m.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}: {m.amount} {m.unit === 'reps' ? 'reps' : 's'} · unverified</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Detail({ id }: { id: string }) {
  const { profile } = useMe();
  // Push-up page: full or knee push-up (remembered on this device). Shell renders on the client, so localStorage is there.
  const [shownId, setShownId] = useState(() => exerciseForPage(id, localStorage));
  // Shell renders this only on the client, so location is there. Camera only on the debug test page.
  const [debug] = useState(() => new URLSearchParams(location.search).get('debug') === '1');
  const ex = findExercise(shownId);
  const variant = variantOf(shownId);
  const choose = (v: PushupVariant) => { saveVariant(localStorage, v); setShownId(VARIANT_EXERCISE[v]); };
  if (!ex) return <p role="alert">Exercise not found. <Link href="/workout/">Back to the library</Link></p>;
  const rule = ex.referee ? referee.REFEREES[ex.referee] : undefined;
  const minor = profile.age !== null && profile.age < 18;
  return (
    <div className="stack" style={{ gap: 'var(--s-lg)', maxWidth: 720 }}>
      <Link href={debug ? '/workout/?debug=1' : '/workout/'} className="small back-link">{debug ? '← Camera test pages' : '← Start workout'}</Link>
      <div className="stack" style={{ gap: 6 }}>
        <div className="row" style={{ gap: 8 }}><span className="label">{ex.difficulty}</span>{debug && <CameraTag ex={ex} />}</div>
        <h1 style={{ margin: 0 }}>{ex.name}</h1>
        <p style={{ margin: 0 }}>{ex.howTo}</p>
      </div>

      <section className="card stack" aria-labelledby="form-title">
        <h2 id="form-title" style={{ margin: 0 }}>Form cues</h2>
        <ul style={{ margin: 0, paddingLeft: 20 }}>{ex.cues.map((c) => <li key={c}>{c}</li>)}</ul>
        <p className="muted small" style={{ margin: 0 }}>Works: {ex.muscles.join(', ')}. Needs: {EQUIP[ex.equipment]}.</p>
        {debug && <p className="muted small" style={{ margin: 0 }}><strong>Camera:</strong> {ex.cameraNote}</p>}
        <p className="small" style={{ margin: 0 }}>{SAFETY_NOTE}</p>
        {minor && <p className="banner" style={{ margin: 0 }}>{UNDER_18_NOTE}</p>}
      </section>

      {debug && rule && <CameraReferee key={`cam-${ex.id}`} ex={ex} rule={rule} minor={minor} variant={variant ? { value: variant, onChange: choose } : undefined} />}
      <ManualLog key={`log-${ex.id}`} ex={ex} />
    </div>
  );
}

export function ExerciseScreen({ id }: { id: string }) {
  return <Shell><Detail id={id} /></Shell>;
}
