'use client';
// Home: greeting, 7-day strip, the selected day's plan as a ring, three stat tiles, your stage goal, recent activity, friends.
// Every number is real data (journey, meals, battles, ranks); missing data shows a friendly empty state, never a made-up value.
// Every control does something real: links go to the page with that data. Nothing here pretends a write happened.
import {
  greetName, initialOf, localToday, mealMacros, overallRank, rankFromXp, STAGES, sumMeals, taskShare, weekStrip, type StripDay,
} from '@pr/core';
import { exerciseName, loadMeals, loadSocial, midnight, name, taskText } from '@pr/data';
import Link from 'next/link';
import { useState } from 'react';
import { ChallengeIcon, ChevronIcon, PageIcon, FlameIcon, FoodIcon, MoonIcon, TargetIcon, TrophyIcon, WorkoutIcon } from '../components/Icons';
import { Ring } from '../components/Ring';
import { EmblemTile } from '../components/RankEmblem';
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
      <div className="hello">
        <div style={{ minWidth: 0 }}>
          <p className="muted" style={{ margin: 0, fontWeight: 700 }}>{greeting(new Date().getHours())} · {new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
          {/* First word of the saved name; the full name stays on Profile. */}
          <h1><PageIcon tab="home" />Hello, {greetName(profile.display_name) ?? 'there'}</h1>
        </div>
        <Link href="/profile/" className="avatar" aria-label="Your profile">{initialOf(profile.display_name, profile.username) ?? '?'}</Link>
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
          <span className="tile-icon flame"><FlameIcon size={20} /></span>
          {!j ? <Skeleton h={28} label="Loading streak" /> : <span className="big">{j.streak}</span>}
          <span className="label">Day streak</span>
          <span className="muted small">{!j ? '' : j.pausedNow ? 'Paused' : `Best ${j.bestStreak}`}</span>
        </Link>
        <Link href="/arena/" className="card stat">
          {rank ? <EmblemTile tier={rank.tier} size={56} /> : <span className="tile-icon"><TrophyIcon size={20} /></span>}
          {!s ? (social.error ? <span className="muted small">Couldn’t load</span> : <Skeleton h={28} label="Loading rank" />) : <span className="big">{rank!.label}</span>}
          <span className="label">Rank</span>
          <span className="muted small">{!rank ? '' : nextRank ? `${(nextRank.xp - rank.xp).toLocaleString()} XP to ${nextRank.label}` : 'Top rank'}</span>
        </Link>
        <Link href="/nutrition/" className="card stat">
          <span className="tile-icon cyan"><FoodIcon size={20} /></span>
          {!j || (!todayMeals && !meals.error) ? <Skeleton h={28} label="Loading calories" />
            : <span className="big">{left === null ? '—' : `≈${Math.abs(Math.round(left / 10) * 10).toLocaleString()}`}</span>}
          <span className="label">{left !== null && left < 0 ? 'kcal over' : 'kcal left'}</span>
          <span className="muted small">{j && !j.targets ? 'Add weight, height, age' : meals.error ? 'Couldn’t load' : 'Estimate'}</span>
        </Link>
      </section>

      <GoalCard j={j} />

      {recent()}
      {friends()}
    </>
  );

  function recent() {
    const items = [
      ...(j ? j.sets.filter((x) => strip[0] && x.date >= strip[0].date).map((x, i) => ({
        when: x.at ?? `${x.date}T12:00`, timed: !!x.at, date: x.date, key: `set:${x.at ?? x.date}:${i}`, href: '/progress/', icon: WorkoutIcon, kind: '',
        title: exerciseName(x.exerciseId), sub: plural(Math.max(0, x.validReps), 'valid rep') + (x.exerciseId === 'plank' ? ' (2 s each)' : ''),
      })) : []),
      ...(meals.data ?? []).map((m) => ({ when: m.eaten_at, timed: true, date: localToday(new Date(m.eaten_at)), key: m.id, href: '/nutrition/', icon: FoodIcon, kind: 'food', title: cap(m.label), sub: `${Math.round(mealMacros(m).kcal)} kcal` })),
      ...(s?.battles ?? []).filter((b) => b.status === 'done').map((b) => {
        const other = b.challenger_id === profile.id ? b.opponent_id : b.challenger_id;
        const res = b.winner_id === null ? 'Draw' : b.winner_id === profile.id ? 'Won' : 'Lost';
        return { when: b.created_at, timed: true, date: localToday(new Date(b.created_at)), key: b.id, href: '/arena/', icon: ChallengeIcon, kind: 'battle', title: `Battle vs ${name(s!.cards[other])}`, sub: `${res} · ${exerciseName(b.exercise_id)}` };
      }),
    ].sort((a, b) => new Date(b.when).getTime() - new Date(a.when).getTime()).slice(0, 6);
    const loading = !j || (!meals.data && !meals.error) || (!s && !social.error);
    return (
      <section className="card" aria-labelledby="recent" style={{ marginBottom: 16 }}>
        <div className="section-head"><h2 id="recent">Recent activity</h2></div>
        {loading ? <Skeleton h={120} /> : !items.length
          ? <Empty title="Nothing this week yet">Sets you finish, meals you log and battles show up here.</Empty>
          : (
            <ul className="list" role="list">
              {items.map((it) => (
                <li key={it.key}>
                  <Link href={it.href} className="list-row">
                    <span className={`list-icon ${it.kind}`}><it.icon /></span>
                    <span className="stack" style={{ gap: 2, flex: 1 }}><strong>{it.title}</strong><span className="muted small">{it.sub}</span></span>
                    <span className="muted small" style={{ textAlign: 'right' }}>{it.date === j!.today ? 'Today' : fmt(it.date, { weekday: 'short' })}
                      {it.timed && <><br />{new Date(it.when).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</>}</span>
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
      .map((id) => ({ id, who: id === profile.id ? 'You' : name(s.cards[id]), init: id === profile.id ? initialOf(profile.display_name, profile.username) : initialOf(s.cards[id]?.display_name), r: overallRank(total(s.xp[id])) }))
      .sort((a, b) => b.r.xp - a.r.xp) : [];
    return (
      <section className="card" aria-labelledby="lb">
        <div className="section-head"><h2 id="lb">Friends leaderboard</h2><Link href="/arena/">Arena <ChevronIcon size={16} /></Link></div>
        {social.error && <ErrorBox message={social.error} retry={social.reload} />}
        {!s ? (!social.error && <Skeleton h={160} />) : board.length < 2
          ? <Empty title="No friends yet">Add friends on the Arena page to compare ranks.</Empty>
          : (
            <ol className="board" aria-label="You and your friends, by total XP">
              {board.map((b, i) => (
                <li key={b.id} className={b.id === profile.id ? 'me' : undefined}>
                  <span className="pos" aria-label={`Place ${i + 1}`}>{i + 1}</span>
                  <span className="avatar sm" aria-hidden="true">{b.init ?? '?'}</span>
                  <span className="who"><strong>{b.who}</strong><span className="muted small">{b.r.label}</span></span>
                  <span className="xp">{b.r.xp.toLocaleString()}<span className="muted small"> XP</span></span>
                </li>
              ))}
            </ol>
          )}
      </section>
    );
  }
}

/** Your stage goal: real progress towards the next stage (the mean of its milestones), and the next milestone to hit. */
function GoalCard({ j }: { j: ReturnType<typeof useJourney>['data'] }) {
  if (!j) return <section className="card" aria-label="Your goal" style={{ marginBottom: 16 }}><Skeleton h={120} label="Loading your goal" /></section>;
  const stage = Math.min(j.plan.stage, STAGES.length - 1);
  const top = stage >= STAGES.length - 1 && j.milestones.every((m) => m.met);
  const pct = Math.round(j.stageProgress * 100);
  const next = j.milestones.find((m) => !m.met);
  return (
    <Link href="/progress/" className="goal-card" aria-labelledby="goal-t">
      <span className="label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><TargetIcon size={16} />Your goal · {STAGES[stage]} stage</span>
      <h2 id="goal-t">{top ? 'Top stage reached' : stage < STAGES.length - 1 ? `Reach ${STAGES[stage + 1]}` : `Finish ${STAGES[stage]}`}</h2>
      <p>{top ? 'Every milestone met. Keep it going.' : next ? `Next: ${next.label} ${next.value} of ${next.target}` : 'Almost there.'}</p>
      <div className="goal-bar">
        <span className="track" role="progressbar" aria-label="Progress to the next stage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></span>
        <strong>{pct}%</strong>
      </div>
    </Link>
  );
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** The picked day's plan as a big ring. Only today can be started, and starting explains where workouts run. */
function DayCard({ day, today, sets, loading }: { day: StripDay | null; today: string | null; sets: { date: string; exerciseId: string; validReps: number; form: number | null }[]; loading: boolean }) {
  if (loading || !day || !today) return <section className="card ring-card" aria-label="Today’s plan"><Skeleton h={180} /></section>;
  const isToday = day.date === today;
  const title = isToday ? 'Today’s plan' : `${fmt(day.date, { weekday: 'long' })}’s plan`;
  const pct = Math.round(day.share * 100);
  const daySets = sets.filter((x) => x.date === day.date);
  const trained = daySets.filter((x) => x.validReps > 0).length;
  // No plan that day: no percentage (there is nothing to be a percentage of). Rest days say "Rest", with a bonus count if you trained.
  return (
    <section className="card ring-card" aria-labelledby="plan">
      <div className="ring-wrap">
        <Ring value={day.plan ? pct : null} max={100} size={132} />
        {day.plan
          ? <span className="ring-num"><strong className="big">{pct}%</strong><span className="muted small">done</span></span>
          : day.status === 'none'
            ? <span className="ring-num"><strong style={{ fontSize: 18 }}>No plan yet</strong><span className="muted small">before your start</span></span>
            : <span className="ring-num ring-rest"><MoonIcon size={30} /><strong style={{ fontSize: 20 }}>Rest day</strong>
              <span className="muted small">{trained ? `+${trained} bonus ${trained === 1 ? 'set' : 'sets'}` : 'recover'}</span></span>}
      </div>
      <div className="stack" style={{ flex: 1, minWidth: 0 }}>
        <h2 id="plan">{title}</h2>
        {!day.plan ? (
          <p className="muted" style={{ margin: 0 }}>{day.status === 'none' ? 'Your plan started after this day.' : trained ? 'No training planned, and you trained anyway. Nice.' : 'No training planned. Recovery is part of the plan.'}</p>
        ) : (
          <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 8 }}>
            {day.plan.tasks.map((t, i) => {
              const share = Math.round(taskShare(t, daySets) * 100);
              return (
                <li key={i} className="task-row">
                  <span>{taskText(t)}</span><span className="muted small">{share}%</span>
                  <span className="bar" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
                </li>
              );
            })}
          </ul>
        )}
        {isToday && day.plan && pct < 100 && <Link href="/workout/" className="btn primary">Start workout</Link>}
        {isToday && day.plan && pct >= 100 && <p style={{ margin: 0, color: 'var(--mint)' }}>Done for today. Nice work.</p>}
        {day.status === 'missed' && <p className="muted small" style={{ margin: 0 }}>Missed. One missed day a week doesn’t break your streak.</p>}
        {day.status === 'planned' && <p className="muted small" style={{ margin: 0 }}>Coming up. You can train it on the day.</p>}
      </div>
    </section>
  );
}

export default function Page() { return <Shell><Dashboard /></Shell>; }
