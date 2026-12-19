'use client';
// Start workout: today's practice from the level plan (Beginner / Intermediate / Advanced), Day 1 -> 2 -> 3 -> repeat.
// NO camera here: reps and seconds are typed or tapped by the user (self-reported). No XP, no finish_session, never rank
// or matchmaking. Progress goes to user_plan / plan_sessions when those tables exist, else stays on this device.
import {
  applySession, clampAmount, goalMet, localToday, parsePlanState, PLAN_LEVEL_NAME, PLAN_LEVELS,
  planDay, practiceStreak, PRACTICE_LABEL, progressText, SAFETY_NOTE, setTarget, targetText, WARM_UP, WEIGHT_SAFETY,
  exerciseMet, type LevelState, type PlanExercise, type PlanLevel, type PlanResults,
} from '@pr/core';
import { loadLevelState, recentPlanSessionDates, saveLevelState, savePlanSession } from '@pr/data';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../lib/db';
import {
  clearDraft, loadDraft, loadPlan, localDate, recordSession, saveDraft, setLevelDebug, type Loaded, type Recorded, type Remote,
} from '../../lib/plan/store';
import { useMe } from '../../lib/session';
import { PageIcon, WorkoutIcon } from '../Icons';

function useRemote(userId: string): Remote | null {
  return useMemo(() => {
    const c = db();
    if (!c) return null;
    return {
      load: () => loadLevelState(c),
      saveSession: (s) => savePlanSession(c, userId, s),
      saveState: (s) => saveLevelState(c, userId, s),
      dates: () => recentPlanSessionDates(c),
    };
  }, [userId]);
}

/** Counts up while running; Stop puts the seconds into the set. */
function HoldTimer({ label, onStop }: { label: string; onStop: (s: number) => void }) {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (start === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [start]);
  const secs = start === null ? 0 : Math.max(0, Math.floor((now - start) / 1000));
  return start === null
    ? <button type="button" onClick={() => { setStart(Date.now()); setNow(Date.now()); }} aria-label={`Start timer, ${label}`}>Start timer</button>
    : <button type="button" className="primary" onClick={() => { onStop(secs); setStart(null); }} aria-label={`Stop timer at ${secs} seconds, ${label}`}>
        <span aria-hidden="true">Stop · {secs} s</span>
      </button>;
}

function SetRow({ ex, i, value, checked, onValue, onCheck }: {
  ex: PlanExercise; i: number; value: number; checked: boolean; onValue: (v: number) => void; onCheck: (c: boolean) => void;
}) {
  const unit = ex.unit === 'seconds' ? 's' : 'reps';
  const step = ex.unit === 'seconds' ? 5 : 1;
  const name = `${ex.name}, set ${i + 1}`;
  const id = `${ex.key}-${i}`;
  return (
    <li className="stack" style={{ gap: 6, padding: '8px 0', borderTop: '1px solid var(--hairline)' }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <label className="row" htmlFor={`${id}-done`} style={{ gap: 8, minHeight: 44, cursor: 'pointer', alignItems: 'center' }}>
          <input id={`${id}-done`} type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)}
            style={{ width: 24, height: 24, minHeight: 24, accentColor: 'var(--accent)' }} />
          <span>Set {i + 1} done</span>
        </label>
        <span className="row" role="group" aria-label={`${name}: ${ex.unit === 'seconds' ? 'seconds held' : 'reps'}`} style={{ gap: 6, marginLeft: 'auto', alignItems: 'center' }}>
          <button type="button" onClick={() => onValue(clampAmount(ex.unit, value - step))} aria-label={`Less, ${name}`}>−</button>
          <input aria-label={`${ex.unit === 'seconds' ? 'Seconds' : 'Reps'}, ${name}`} inputMode="numeric" value={String(value)}
            onChange={(e) => onValue(clampAmount(ex.unit, Number(e.target.value.replace(/\D/g, '') || 0)))}
            style={{ width: 64, textAlign: 'center' }} />
          <span className="muted small" aria-hidden="true">{unit}</span>
          <button type="button" onClick={() => onValue(clampAmount(ex.unit, value + step))} aria-label={`More, ${name}`}>+</button>
        </span>
      </div>
      {ex.unit === 'seconds' && <HoldTimer label={name} onStop={(s) => { onValue(clampAmount('seconds', s)); onCheck(true); }} />}
    </li>
  );
}

type Sets = Record<string, number[]>;
type Checks = Record<string, boolean[]>;

function ExerciseCard({ ex, level, values, checks, setValue, setCheck, counted = true }: {
  ex: PlanExercise; level: PlanLevel; values: number[]; checks: boolean[]; counted?: boolean;
  setValue: (i: number, v: number) => void; setCheck: (i: number, c: boolean) => void;
}) {
  const done = exerciseMet(ex, values.map((v, i) => (checks[i] ? v : null)));
  return (
    <section className="card stack" aria-labelledby={`ex-${ex.key}`} style={{ gap: 8 }} data-exercise={ex.key}>
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <span className="list-icon" aria-hidden="true"><WorkoutIcon /></span>
        <span className="stack" style={{ gap: 2, minWidth: 0 }}>
          <h3 id={`ex-${ex.key}`} style={{ margin: 0 }}>{ex.name}</h3>
          <span><strong>{targetText(ex)}</strong>{counted && done && <span className="small" style={{ color: 'var(--mint)' }}> · target reached</span>}</span>
        </span>
        <span className="row" style={{ gap: 6, marginLeft: 'auto', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {ex.needsBar && <span className="tag">Needs a bar</span>}
          {ex.weighted && <span className="tag">Backpack</span>}
          {!counted && <span className="tag">Warm-up</span>}
        </span>
      </div>
      <p className="small" style={{ margin: 0 }}>{ex.tip}</p>
      {ex.alt && <p className="muted small" style={{ margin: 0 }}>{ex.alt}</p>}
      {counted && ex.weighted && level !== 'advanced' && <p className="banner small" style={{ margin: 0 }} role="note">{WEIGHT_SAFETY}</p>}
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {Array.from({ length: ex.sets }, (_, i) => (
          <SetRow key={i} ex={ex} i={i} value={values[i] ?? setTarget(ex, i)} checked={!!checks[i]}
            onValue={(v) => setValue(i, v)} onCheck={(c) => setCheck(i, c)} />
        ))}
      </ul>
    </section>
  );
}

type Finished = { met: boolean; missed: string[]; before: LevelState; after: LevelState; leveledUp: boolean; saved: Recorded; streak: number };

function FinishScreen({ f, onAgain }: { f: Finished; onAgain: () => void }) {
  const headRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headRef.current?.focus(); }, []);
  return (
    <div className="stack" style={{ gap: 'var(--s-lg)', maxWidth: 720 }}>
      <div className="stack" style={{ gap: 4 }}>
        <span className="label">{PRACTICE_LABEL}</span>
        <h1 ref={headRef} tabIndex={-1} style={{ margin: 0 }}>{f.met ? 'Goal met' : 'Goal not met'}</h1>
      </div>
      <section className="card stack" aria-label="Session result" style={{ gap: 8 }}>
        {f.leveledUp
          ? <p style={{ margin: 0 }}><strong>Level up!</strong> You’re now {PLAN_LEVEL_NAME[f.after.level]}. Next time starts at Day 1.</p>
          : <p style={{ margin: 0 }}><strong>{PLAN_LEVEL_NAME[f.after.level]}</strong> · {progressText(f.after)}</p>}
        {!f.met && f.missed.length > 0 && <p className="small" style={{ margin: 0 }}>Below target: {f.missed.join(', ')}. The count goes back to 0, your level stays.</p>}
        {f.met && !f.leveledUp && f.after.level !== 'advanced' && <p className="small" style={{ margin: 0 }}>Hit every target 3 sessions in a row to move up.</p>}
        <p className="small" style={{ margin: 0 }}>Next: Day {f.after.nextDay} of 3 · Practice streak: {f.streak} {f.streak === 1 ? 'day' : 'days'}</p>
        <p className="muted small" role="status" style={{ margin: 0 }}>
          {f.saved.savedOnServer ? 'Saved.' : f.saved.note}
        </p>
        <p className="muted small" style={{ margin: 0 }}>Practice is self-reported, so it doesn’t change your rank. Ranked matches use the camera.</p>
      </section>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Link href="/" className="btn primary">Done</Link>
        <button type="button" onClick={onAgain}>See next session</button>
      </div>
    </div>
  );
}

export function PlanWorkout({ debug }: { debug: boolean }) {
  const { session } = useMe();
  const remote = useRemote(session.user.id);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [sets, setSets] = useState<Sets>({});
  const [checks, setChecks] = useState<Checks>({});
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState<Finished | null>(null);

  useEffect(() => {
    let live = true;
    loadPlan(localStorage, remote, parsePlanState).then((l) => {
      if (!live) return;
      // Restore the in-progress sets for this level and day (reload / closed tab).
      const d = loadDraft(localStorage, l.state.level, l.state.nextDay);
      setSets((d?.results ?? {}) as Sets);
      setChecks(d?.checked ?? {});
      setLoaded(l);
    });
    return () => { live = false; };
  }, [remote]);

  const state = loaded?.state;
  const day = state ? planDay(state.level, state.nextDay) : null;

  useEffect(() => {
    if (!state || (!Object.keys(sets).length && !Object.keys(checks).length)) return;
    saveDraft(localStorage, { level: state.level, day: state.nextDay, results: sets as PlanResults, checked: checks });
  }, [sets, checks]); // eslint-disable-line react-hooks/exhaustive-deps

  if (finished) return <FinishScreen f={finished} onAgain={() => setFinished(null)} />;
  if (!loaded || !state || !day) return <p className="muted" role="status">Loading your plan…</p>;

  const valuesOf = (ex: PlanExercise) => Array.from({ length: ex.sets }, (_, i) => sets[ex.key]?.[i] ?? setTarget(ex, i));
  const setValue = (key: string) => (i: number, v: number) =>
    setSets((s) => { const a = [...(s[key] ?? [])]; a[i] = v; return { ...s, [key]: a }; });
  const setCheck = (key: string) => (i: number, c: boolean) =>
    setChecks((s) => { const a = [...(s[key] ?? [])]; a[i] = c; return { ...s, [key]: a }; });

  const results = (): PlanResults => Object.fromEntries(
    day.exercises.map((ex) => [ex.key, valuesOf(ex).map((v, i) => (checks[ex.key]?.[i] ? v : null))]),
  );
  const finish = async () => {
    setBusy(true);
    const r = results();
    const met = goalMet(day, r);
    const { state: after, leveledUp } = applySession(state, met);
    const saved = await recordSession(localStorage, remote, { level: state.level, day: state.nextDay, goalMet: met, results: r }, after);
    if (saved.savedOnDevice || saved.savedOnServer) clearDraft(localStorage);
    const dates = [...loaded.dates, new Date().toISOString()].map(localDate).filter(Boolean);
    setFinished({
      met, before: state, after, leveledUp, saved,
      missed: day.exercises.filter((ex) => !exerciseMet(ex, r[ex.key])).map((ex) => ex.name),
      streak: practiceStreak(dates, localToday()),
    });
    setLoaded({ ...loaded, state: after, dates: [...loaded.dates, new Date().toISOString()] });
    setSets({}); setChecks({});
    setBusy(false);
    scrollTo({ top: 0 });
  };
  const switchLevel = async (lv: PlanLevel) => {
    const st = await setLevelDebug(localStorage, remote, lv);
    clearDraft(localStorage);
    setLoaded({ ...loaded, state: st });
  };
  const streak = practiceStreak(loaded.dates.map(localDate).filter(Boolean), localToday());

  return (
    <div className="stack" style={{ gap: 'var(--s-lg)', maxWidth: 720 }}>
      <div className="stack" style={{ gap: 4 }}>
        <span className="label">{PRACTICE_LABEL}</span>
        <h1 style={{ margin: 0 }}><PageIcon tab="train" />Start <em className="serif">workout</em></h1>
        <p style={{ margin: 0 }}><strong>{PLAN_LEVEL_NAME[state.level]}</strong> · Day {state.nextDay} of 3: {day.title}</p>
        <p className="muted small" style={{ margin: 0 }}>{progressText(state)} · Practice streak: {streak} {streak === 1 ? 'day' : 'days'}</p>
        <p className="muted small" style={{ margin: 0 }}>Tick each set when you finish it and set the number you really did. Goal met = every exercise reaches the low end of its target. {SAFETY_NOTE}</p>
        {loaded.note && <p className="muted small" role="status" style={{ margin: 0 }}>{loaded.note}</p>}
      </div>
      {/* Advanced: once for the whole day; Beginner / Intermediate: on each weighted exercise. */}
      {state.level === 'advanced' && <p className="banner small" role="note" style={{ margin: 0 }}><strong>Weights:</strong> {WEIGHT_SAFETY}</p>}

      {debug && (
        <section className="banner stack" aria-label="Debug: level" style={{ gap: 8 }}>
          <strong>Debug: level</strong>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {PLAN_LEVELS.map((lv) => (
              <button key={lv} type="button" aria-pressed={state.level === lv} onClick={() => switchLevel(lv)}>{PLAN_LEVEL_NAME[lv]}</button>
            ))}
          </div>
        </section>
      )}

      <ExerciseCard ex={WARM_UP} level={state.level} counted={false} values={valuesOf(WARM_UP)} checks={checks[WARM_UP.key] ?? []}
        setValue={setValue(WARM_UP.key)} setCheck={setCheck(WARM_UP.key)} />
      {day.exercises.map((ex) => (
        <ExerciseCard key={`${state.level}-${state.nextDay}-${ex.key}`} ex={ex} level={state.level} values={valuesOf(ex)} checks={checks[ex.key] ?? []}
          setValue={setValue(ex.key)} setCheck={setCheck(ex.key)} />
      ))}

      <button type="button" className="primary" onClick={finish} disabled={busy}>{busy ? 'Saving…' : 'Finish session'}</button>
    </div>
  );
}
