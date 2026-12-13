'use client';
// Home: 7-day strip, the selected day's plan as a ring, three stat cards, recent activity, friends.
// Every control does something real: links go to the page with that data; "Start workout" opens an honest
// explanation (the camera referee runs only in the phone app today). Nothing here pretends a write happened.
import { localToday, mealMacros, overallRank, rankFromXp, sumMeals, taskShare, weekStrip, type StripDay } from '@pr/core';
import { exerciseName, loadMeals, loadSocial, midnight, name, taskText } from '@pr/data';
import Link from 'next/link';
import { useState } from 'react';
import { ExplainButton, WORKOUT } from '../components/Explain';
import { ChallengeIcon, FoodIcon, WorkoutIcon } from '../components/Icons';
import { Ring } from '../components/Ring';
import { Shell } from '../components/Shell';
import { Empty, ErrorBox, Skeleton } from '../components/States';
import { db } from '../lib/db';
import { useLoad } from '../lib/hooks';
import { useJourney } from '../lib/useJourney';
import { useMe } from '../lib/session';

const total = (xp: Record<string, number> | undefined) => Object.values(xp ?? {});
const noon = (d: string) => new Date(`${d}T12:00`);
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => noon(d).toLocaleDateString(undefined, o);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
function greeting(h: number) { return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

const STATUS_TEXT: Record<StripDay['status'], string> = {
  done: 'done', missed: 'missed', rest: 'rest day', paused: 'paused', pending: 'in progress', planned: 'training planned', none: 'before your plan',
};

function Dashboard() {
  const { profile } = useMe();
  const journey = useJourney();
  const social = useLoad(`social:${profile.id}`, () => loadSocial(db()!, profile.id));
  // Last 7 days of meals: today's feed the calories card, the rest feed recent activity.
  const meals = useLoad(`meals7:${profile.id}`, () => loadMeals(db()!, midnight(6)));
  const j = journey.data, s = social.data;
  const [picked, setPicked] = useState<string | null>(null);

  const strip = j ? weekStrip(j.today, j.days, j.week, j.sets) : [];
  const day = strip.find((d) => d.date === (picked ?? j?.today)) ?? null;

  const rank = s ? overallRank(total(s.xp[profile.id])) : null;
  const nextRank = rank?.next != null ? rankFromXp(rank.next) : null;
  const todayMeals = meals.data && j ? meals.data.filter((m) => localToday(new Date(m.eaten_at)) === j.today) : null;
  const left = j?.targets && todayMeals ? j.targets.kcal - sumMeals(todayMeals).kcal : null;

  return (
    <>
      <div className="head">
        <h1>{greeting(new Date().getHours())}, <em className="serif">{profile.display_name || 'athlete'}</em></h1>
        <span className="muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </div>
      {journey.error && <ErrorBox message={journey.error} retry={journey.reload} />}

      {/* 7-day strip: picks which day the plan card shows. */}
      <section aria-label="This week" className="strip">
        {!j ? <Skeleton h={72} label="Loading this week" /> : strip.map((d) => {
          const today = d.date === j.today;
          return (
            <button key={d.date} type="button" className={`day s-${d.status}${today ? ' today' : ''}`} aria-pressed={d.date === day?.date}
              aria-label={`${fmt(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}${today ? ', today' : ''}: ${STATUS_TEXT[d.status]}`}
              onClick={() => setPicked(d.date)}>
              <span className="small">{fmt(d.date, { weekday: 'narrow' })}</span>
              <strong>{fmt(d.date, { day: 'numeric' })}</strong>
              <span className="dot" aria-hidden="true" />
            </button>
          );
        })}
      </section>

      <DayCard day={day} today={j?.today ?? null} sets={j?.sets ?? []} loading={!j} />

      <section aria-label="Your stats" className="stats">
        <Link href="/progress/" className="card stat">
          <span className="label">Streak</span>
          {!j ? <Skeleton h={28} label="Loading streak" /> : <span className="big">{j.streak}</span>}
          <span className="muted small">{!j ? '' : j.pausedNow ? 'Paused' : `${j.streak === 1 ? 'day' : 'days'} · best ${j.bestStreak}`}</span>
        </Link>
        <Link href="/arena/" className="card stat">
          <span className="label">Rank</span>
          {!s ? (social.error ? <span className="muted small">Couldn’t load</span> : <Skeleton h={28} label="Loading rank" />) : <span className="big">{rank!.label}</span>}
          <span className="muted small">{!rank ? '' : nextRank ? `${(nextRank.xp - rank.xp).toLocaleString()} XP to ${nextRank.label}` : 'Top rank'}</span>
        </Link>
        <Link href="/nutrition/" className="card stat">
          <span className="label">Calories left</span>
          {!j || (!todayMeals && !meals.error) ? <Skeleton h={28} label="Loading calories" />
            : <span className="big">{left === null ? '—' : `≈${Math.abs(Math.round(left / 10) * 10).toLocaleString()}`}</span>}
          <span className="muted small">{j && !j.targets ? 'Add weight, height, age' : meals.error ? 'Couldn’t load' : left !== null && left < 0 ? 'kcal over' : 'kcal, estimate'}</span>
        </Link>
      </section>

      {recent()}
      {friends()}
    </>
  );

  function recent() {
    const items = [
      ...(j ? groupSets(j.sets.filter((x) => strip[0] && x.date >= strip[0].date)) : []),
      ...(meals.data ?? []).map((m) => ({ date: localToday(new Date(m.eaten_at)), key: m.id, href: '/nutrition/', icon: FoodIcon, title: cap(m.label), sub: `${Math.round(mealMacros(m).kcal)} kcal` })),
      ...(s?.battles ?? []).filter((b) => b.status === 'done').map((b) => {
        const other = b.challenger_id === profile.id ? b.opponent_id : b.challenger_id;
        const res = b.winner_id === null ? 'Draw' : b.winner_id === profile.id ? 'Won' : 'Lost';
        return { date: localToday(new Date(b.created_at)), key: b.id, href: '/arena/', icon: ChallengeIcon, title: `Battle vs ${name(s!.cards[other])}`, sub: `${res} · ${exerciseName(b.exercise_id)}` };
      }),
    ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
    const loading = !j || (!meals.data && !meals.error) || (!s && !social.error);
    return (
      <section className="card" aria-labelledby="recent" style={{ marginBottom: 16 }}>
        <h2 id="recent" style={{ marginBottom: 12 }}>Recent activity</h2>
        {loading ? <Skeleton h={120} /> : !items.length
          ? <Empty title="Nothing this week yet">Sets you finish, meals you log and battles you play in the phone app show up here.</Empty>
          : (
            <ul className="list" role="list">
              {items.map((it) => (
                <li key={it.key}>
                  <Link href={it.href} className="list-row">
                    <span className="list-icon"><it.icon /></span>
                    <span className="stack" style={{ gap: 2, flex: 1 }}><strong>{it.title}</strong><span className="muted small">{it.sub}</span></span>
                    <span className="muted small">{it.date === j!.today ? 'Today' : fmt(it.date, { weekday: 'short' })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
      </section>
    );
  }

  function friends() {
    const board = s ? [profile.id, ...s.friends.map((f) => f.id)]
      .map((id) => ({ id, who: id === profile.id ? 'You' : name(s.cards[id]), r: overallRank(total(s.xp[id])) }))
      .sort((a, b) => b.r.xp - a.r.xp) : [];
    return (
      <section className="card" aria-labelledby="lb">
        <h2 id="lb" style={{ marginBottom: 12 }}>Friends leaderboard</h2>
        {social.error && <ErrorBox message={social.error} retry={social.reload} />}
        {!s ? (!social.error && <Skeleton h={160} />) : board.length < 2
          ? <Empty title="No friends yet">Add friends in the phone app to compare ranks.</Empty>
          : (
            <div className="scroll">
              <table>
                <caption className="sr-only">You and your friends, by total XP</caption>
                <thead><tr><th scope="col" className="num">#</th><th scope="col">Name</th><th scope="col">Rank</th><th scope="col" className="num">XP</th></tr></thead>
                <tbody>
                  {board.map((b, i) => (
                    <tr key={b.id} className={b.id === profile.id ? 'me' : undefined}>
                      <td className="num">{i + 1}</td><th scope="row">{b.who}</th><td>{b.r.label}</td><td className="num">{b.r.xp.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
    );
  }
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** One row per day and exercise: "Push-ups · 24 valid reps". */
function groupSets(sets: { date: string; exerciseId: string; validReps: number }[]) {
  const by = new Map<string, { date: string; ex: string; reps: number }>();
  for (const x of sets) {
    const k = `${x.date}:${x.exerciseId}`;
    const g = by.get(k) ?? { date: x.date, ex: x.exerciseId, reps: 0 };
    g.reps += Math.max(0, x.validReps);
    by.set(k, g);
  }
  return [...by.values()].map((g) => ({
    date: g.date, key: `set:${g.date}:${g.ex}`, href: '/progress/', icon: WorkoutIcon,
    title: exerciseName(g.ex), sub: g.ex === 'plank' ? plural(g.reps, 'valid rep') + ' (2 s each)' : plural(g.reps, 'valid rep'),
  }));
}

/** The picked day's plan as a big ring. Only today can be started, and starting explains where workouts run. */
function DayCard({ day, today, sets, loading }: { day: StripDay | null; today: string | null; sets: { date: string; exerciseId: string; validReps: number; form: number | null }[]; loading: boolean }) {
  if (loading || !day || !today) return <section className="card ring-card" aria-label="Today’s plan"><Skeleton h={180} /></section>;
  const isToday = day.date === today;
  const title = isToday ? 'Today’s plan' : `${fmt(day.date, { weekday: 'long' })}’s plan`;
  const pct = Math.round(day.share * 100);
  const daySets = sets.filter((x) => x.date === day.date);
  return (
    <section className="card ring-card" aria-labelledby="plan">
      <div className="ring-wrap">
        <Ring value={pct} max={100} size={148} />
        <span className="ring-num"><strong className="big">{pct}%</strong><span className="muted small">{day.plan ? 'done' : 'no plan'}</span></span>
      </div>
      <div className="stack" style={{ flex: 1, minWidth: 0 }}>
        <h2 id="plan">{title}</h2>
        {!day.plan ? (
          <p className="muted" style={{ margin: 0 }}>{day.status === 'none' ? 'Your plan started after this day.' : day.share > 0 ? 'Rest day, and you trained anyway.' : 'Rest day. Recovery is part of the plan.'}</p>
        ) : (
          <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 6 }}>
            {day.plan.tasks.map((t, i) => (
              <li key={i} className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span>{taskText(t)}</span><span className="muted small">{Math.round(taskShare(t, daySets) * 100)}%</span>
              </li>
            ))}
          </ul>
        )}
        {isToday && day.plan && pct < 100 && <ExplainButton copy={WORKOUT}>Start workout</ExplainButton>}
        {isToday && day.plan && pct >= 100 && <p style={{ margin: 0, color: 'var(--mint)' }}>Done for today. Nice work.</p>}
        {day.status === 'missed' && <p className="muted small" style={{ margin: 0 }}>Missed. One missed day a week doesn’t break your streak.</p>}
        {day.status === 'planned' && <p className="muted small" style={{ margin: 0 }}>Coming up. You can train it on the day.</p>}
      </div>
    </section>
  );
}

export default function Page() { return <Shell><Dashboard /></Shell>; }
