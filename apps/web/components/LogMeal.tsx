'use client';
// Log a meal by hand: search the shared food list, set portions, pick the meal, save through log_meal (the same
// server function the phone app uses). Shown as saved only after the server returns the new meal's id.
// No photo scan on the web (needs the scan function's upload + consent flow).
import { ESTIMATE, MEAL_LABELS, mealLabelAt, mealTotals, newItem, roundKcal, scaled, searchFoods, stepPortion, type MealItem, type MealLabel } from '@pr/core';
import { logMeal } from '@pr/data';
import { forwardRef, useState } from 'react';
import { db } from '../lib/db';
import { friendly } from '../lib/db';
import { Sheet } from './Sheet';

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export const LogMealSheet = forwardRef<HTMLDialogElement, { onSaved: (text: string) => void }>(function LogMealSheet({ onSaved }, ref) {
  const [label, setLabel] = useState<MealLabel>(() => mealLabelAt(new Date().getHours()));
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<MealItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = mealTotals(items);
  const found = searchFoods(query);

  const save = async () => {
    if (busy || !items.length) return;
    setBusy(true); setError(null);
    try {
      await logMeal(db()!, label, items);
      const text = `${cap(label)} logged: about ${roundKcal(total.kcal).toLocaleString()} kcal.`;
      setItems([]); setQuery('');
      (ref as React.RefObject<HTMLDialogElement | null>).current?.close();
      onSaved(text);
    } catch (e) {
      setError(friendly(e, navigator.onLine));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet ref={ref} id="logmeal-title" title="Log a meal">
      <div className="row" role="group" aria-label="Meal" style={{ gap: 8, flexWrap: 'wrap' }}>
        {MEAL_LABELS.map((l) => <button key={l} type="button" aria-pressed={l === label} onClick={() => setLabel(l)}>{cap(l)}</button>)}
      </div>

      {items.length > 0 && (
        <ul className="list" role="list" aria-label="In this meal">
          {items.map((it) => {
            const s = scaled(it);
            return (
              <li key={it.key} className="list-row" style={{ flexWrap: 'wrap' }}>
                <span className="stack" style={{ gap: 2, flex: '1 1 140px' }}>
                  <strong>{it.name}</strong>
                  <span className="muted small">{Math.round(s.grams)} g · ≈{roundKcal(s.kcal)} kcal</span>
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <button type="button" aria-label={`Less ${it.name}`} onClick={() => setItems((xs) => xs.map((x) => (x.key === it.key ? stepPortion(x, -1) : x)))}>−</button>
                  <span aria-live="polite" style={{ minWidth: 40, textAlign: 'center' }}>×{it.portion}</span>
                  <button type="button" aria-label={`More ${it.name}`} onClick={() => setItems((xs) => xs.map((x) => (x.key === it.key ? stepPortion(x, 1) : x)))}>+</button>
                  <button type="button" aria-label={`Remove ${it.name}`} onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))}>✕</button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <label className="stack" style={{ gap: 6 }}>
        <span className="label">Add food</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="roti, dal, idli, eggs…" autoComplete="off" />
      </label>
      <ul className="list" role="list" aria-label="Foods">
        {found.map((f) => (
          <li key={f.name}>
            <button type="button" className="list-row" disabled={items.length >= 30} onClick={() => setItems((xs) => [...xs, newItem(f)])}>
              <span className="stack" style={{ gap: 2, flex: 1 }}><strong>{f.name}</strong><span className="muted small">{f.serving} · ≈{roundKcal(f.kcal)} kcal</span></span>
              <span aria-hidden="true" style={{ color: 'var(--accent)', fontSize: 22 }}>+</span>
              <span className="sr-only">Add</span>
            </button>
          </li>
        ))}
      </ul>
      {query.trim() !== '' && !found.length && <p className="muted small" style={{ margin: 0 }}>Not in our list yet. Pick the closest match and change the portion.</p>}
      <p className="muted small" style={{ margin: 0 }}>Typical home portions. {ESTIMATE}.</p>

      {error && <p className="banner err" role="alert" style={{ margin: 0 }}>Couldn’t log this meal: {error}</p>}
      <button type="button" className="primary" disabled={busy || !items.length} onClick={save}>
        {busy ? 'Logging…' : items.length ? `Log ${label} · ≈${roundKcal(total.kcal).toLocaleString()} kcal` : 'Add a food to log'}
      </button>
    </Sheet>
  );
});
