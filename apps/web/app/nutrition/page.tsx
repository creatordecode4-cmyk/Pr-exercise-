'use client';
import { ESTIMATE, NOT_MEDICAL_ADVICE, addDays, kcalByDay, macroTargets, mealMacros, roundKcal, sumMeals } from '@pr/core';
import { loadMeals, midnight } from '@pr/data';
import { useEffect, useRef, useState } from 'react';
import { BarChart } from '../../components/BarChart';
import { LogMealSheet } from '../../components/LogMeal';
import { openOn } from '../../components/Sheet';
import { Ring } from '../../components/Ring';
import { Shell } from '../../components/Shell';
import { Empty, ErrorBox, Skeleton } from '../../components/States';
import { db } from '../../lib/db';
import { useLoad } from '../../lib/hooks';
import { useJourney } from '../../lib/useJourney';
import { useMe } from '../../lib/session';
import { PageIcon } from '../../components/Icons';

const MACROS = [
  { key: 'protein_g', label: 'Protein', color: 'var(--mint)' },
  { key: 'carbs_g', label: 'Carbs', color: 'var(--accent)' },
  { key: 'fat_g', label: 'Fat', color: 'var(--blue)' },
] as const;

function Nutrition() {
  const { profile } = useMe();
  const journey = useJourney();
  const meals = useLoad(`week-meals:${profile.id}`, () => loadMeals(db()!, midnight(6)));
  const t = journey.data?.targets ?? null;
  const today = journey.data?.today;
  const sheet = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => openOn('log', () => sheet.current?.showModal()), []);

  const todays = meals.data && today ? meals.data.filter((m) => new Date(m.eaten_at) >= midnight()) : null;
  const eaten = todays ? sumMeals(todays) : null;
  const goal = t ? macroTargets(t.kcal, t.proteinG) : null;
  const days = today ? Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)) : [];
  const perDay = meals.data && days.length ? kcalByDay(meals.data, days).map(roundKcal) : [];

  return (
    <>
      <div className="head">
        <h1><PageIcon tab="food" />Your <em className="serif">fuel</em></h1>
        <span className="muted">{ESTIMATE}. {NOT_MEDICAL_ADVICE}</span>
      </div>
      <div className="row" style={{ marginBottom: 16 }}>
        <button type="button" className="primary" aria-haspopup="dialog" onClick={() => sheet.current?.showModal()}>Log a meal</button>
      </div>
      {saved && <p className="banner" role="status">{saved}</p>}
      <LogMealSheet ref={sheet} onSaved={(t) => { setSaved(t); meals.reload(); }} />
      {(meals.error || journey.error) && <ErrorBox message={(meals.error || journey.error)!} retry={() => { meals.reload(); journey.reload(); }} />}

      <div className="grid two" style={{ marginBottom: 16 }}>
        <section className="card" aria-labelledby="today">
          <h2 id="today" style={{ marginBottom: 12 }}>Today</h2>
          {!eaten || !journey.data ? <Skeleton h={180} /> : !t
            ? <Empty title="No daily target yet">Add your weight, height and age to get one.</Empty>
            : (
              <div className="row" style={{ gap: 24 }}>
                <div style={{ position: 'relative' }}>
                  <Ring value={eaten.kcal} max={t.kcal} />
                  <div style={{ position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', textAlign: 'center' }}>
                    <span className="big">≈{roundKcal(eaten.kcal).toLocaleString()}</span>
                    <span className="muted" style={{ fontSize: 13 }}>of {t.kcal.toLocaleString()} kcal</span>
                  </div>
                </div>
                <div className="stack" style={{ flex: 1, minWidth: 200 }}>
                  {MACROS.map((m) => {
                    const got = Math.round(eaten[m.key]), want = goal![m.key];
                    return (
                      <div key={m.key} className="stack" style={{ gap: 4 }}>
                        <div className="row" style={{ justifyContent: 'space-between' }}><span>{m.label}</span><span className="muted">≈{got} / {want} g</span></div>
                        <div className="bar" role="progressbar" aria-label={`${m.label}: about ${got} of ${want} grams`} aria-valuenow={got} aria-valuemin={0} aria-valuemax={want}>
                          <span style={{ width: `${Math.min(100, (got / Math.max(1, want)) * 100)}%`, background: m.color }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
        </section>

        <section className="card" aria-labelledby="week">
          <h2 id="week" style={{ marginBottom: 12 }}>Last 7 days</h2>
          {!meals.data || !today ? <Skeleton h={220} /> : perDay.every((k) => k === 0)
            ? <Empty title="No meals logged this week">Tap “Log a meal” above, or scan a meal in the phone app.</Empty>
            : <BarChart title="Calories eaten per day (estimates)" unit="kcal"
                labels={days.map((d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' }))} values={perDay}
                target={t ? { value: t.kcal, label: `Target ${t.kcal.toLocaleString()}` } : undefined} />}
        </section>
      </div>

      <section className="card" aria-labelledby="meals">
        <h2 id="meals" style={{ marginBottom: 12 }}>Today’s meals</h2>
        {!todays ? (!meals.error && <Skeleton h={140} />) : !todays.length
          ? <Empty title="Nothing logged today">Tap “Log a meal” to add one.</Empty>
          : (
            <div className="scroll">
              <table>
                <caption className="sr-only">Meals logged today, with estimated calories and macros</caption>
                <thead><tr>
                  <th scope="col">Meal</th><th scope="col">Time</th><th scope="col">Items</th>
                  <th scope="col" className="num">kcal ≈</th><th scope="col" className="num">Protein g</th><th scope="col" className="num">Carbs g</th><th scope="col" className="num">Fat g</th>
                </tr></thead>
                <tbody>
                  {todays.map((m) => {
                    const x = mealMacros(m);
                    return (
                      <tr key={m.id}>
                        <th scope="row" style={{ textTransform: 'capitalize' }}>{m.label}</th>
                        <td>{new Date(m.eaten_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</td>
                        <td>{m.meal_items.map((i) => i.name).join(', ')}</td>
                        <td className="num">{roundKcal(x.kcal).toLocaleString()}</td>
                        <td className="num">{Math.round(x.protein_g)}</td><td className="num">{Math.round(x.carbs_g)}</td><td className="num">{Math.round(x.fat_g)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
      </section>
    </>
  );
}

export default function Page() { return <Shell><Nutrition /></Shell>; }
