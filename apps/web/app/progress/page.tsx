'use client';
// Progress: streak, badges, month calendar, weekly reps, XP and rank, body stats. Everything comes from data we already
// store (plan days, finished sets, battle results, ranks, profile). Badges are worked out from the best streak, not saved.
// Weight history is not stored yet, so only the current weight is shown ("needs backend").
import { addDays, addMonths, badges, monthGrid, overallRank, perWeek, rankFromXp, weekStart, type CalStatus } from '@pr/core';
import { loadBattleXp, loadSocial } from '@pr/data';
import { useState } from 'react';
import { BarChart } from '../../components/BarChart';
import { EmblemTile } from '../../components/RankEmblem';
import { Shell } from '../../components/Shell';
import { Empty, ErrorBox, Skeleton } from '../../components/States';
import { db } from '../../lib/db';
import { useLoad } from '../../lib/hooks';
import { useJourney } from '../../lib/useJourney';
import { useMe } from '../../lib/session';
import { PageIcon } from '../../components/Icons';

const WEEKS = 8;
const noon = (d: string) => new Date(`${d}T12:00`);
const short = (d: string) => noon(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const CAL_TEXT: Record<CalStatus, string> = {
  done: 'Done', missed: 'Missed', rest: 'Rest', paused: 'Paused', pending: 'Today', planned: 'Planned', none: 'Before your plan', future: '',
};
const LEGEND: CalStatus[] = ['done', 'missed', 'rest', 'planned'];

function Progress() {
  const { profile } = useMe();
  const journey = useJourney();
  const j = journey.data;
  const first = j ? addDays(weekStart(j.today), -(WEEKS - 1) * 7) : null;
  const social = useLoad(`social:${profile.id}`, () => loadSocial(db()!, profile.id));
  const battleXp = useLoad(first ? `battlexp:${profile.id}:${first}` : null, () => loadBattleXp(db()!, profile.id, new Date(`${first}T00:00`)));
  const [month, setMonth] = useState<string | null>(null);

  if (journey.error) return <><Head /><ErrorBox message={journey.error} retry={journey.reload} /></>;
  if (!j) return <><Head /><Skeleton h={160} /><div style={{ height: 16 }} /><Skeleton h={260} /></>;

  const shown = month ?? j.today.slice(0, 7);
  const minMonth = j.plan.start_date.slice(0, 7), maxMonth = j.today.slice(0, 7);
  const grid = monthGrid(shown, j.today, j.days, j.week);
  const list = badges(j.streak, j.bestStreak);
  const nextBadge = list.find((b) => !b.unlocked);

  const reps = perWeek(j.sets, (x) => x.validReps, j.today, WEEKS);
  const xpRows = [...j.sets.map((x) => ({ date: x.date, xp: x.xp ?? 0 })), ...(battleXp.data ?? [])];
  const xp = perWeek(xpRows, (x) => x.xp, j.today, WEEKS);
  const rank = social.data ? overallRank(Object.values(social.data.xp[profile.id] ?? {})) : null;
  const next = rank?.next != null ? rankFromXp(rank.next) : null;
  const toNext = rank && rank.next != null ? Math.round(((rank.xp - rank.floor) / (rank.next - rank.floor)) * 100) : 100;

  const bmi = profile.weight_kg && profile.height_cm ? Math.round((profile.weight_kg / (profile.height_cm / 100) ** 2) * 10) / 10 : null;

  return (
    <>
      <Head />
      <div className="grid two" style={{ marginBottom: 16 }}>
        <section className="card stack" aria-labelledby="streak">
          <h2 id="streak">Streak</h2>
          <div className="row" style={{ gap: 24, alignItems: 'flex-end' }}>
            <div className="stack" style={{ gap: 2 }}><span className="big">{j.streak}</span><span className="muted small">current {j.streak === 1 ? 'day' : 'days'}</span></div>
            <div className="stack" style={{ gap: 2 }}><span className="big" style={{ color: 'var(--accent)' }}>{j.bestStreak}</span><span className="muted small">best</span></div>
          </div>
          <p className="muted" style={{ margin: 0 }}>{streakLine(j.streak, j.bestStreak, j.pausedNow)}</p>
          <p className="muted small" style={{ margin: 0 }}>Rest days and pauses never break it, and one missed day a week is forgiven.</p>
        </section>

        <section className="card stack" aria-labelledby="badges">
          <h2 id="badges">Badges</h2>
          <ul className="medals" role="list">
            {list.map((b) => (
              <li key={b.days} className={b.unlocked ? 'medal on' : 'medal'}>
                <span className="medal-num" aria-hidden="true">{b.days}</span>
                <span className="small">{b.unlocked ? 'Unlocked' : `${b.toGo} to go`}</span>
                <span className="sr-only">{b.days}-day streak badge: {b.unlocked ? 'unlocked' : `locked, ${b.toGo} more days in a row`}</span>
              </li>
            ))}
          </ul>
          <p className="muted small" style={{ margin: 0 }}>{nextBadge ? `Next: ${nextBadge.days} days in a row.` : 'Every badge unlocked. Legendary.'}</p>
        </section>
      </div>

      <section className="card" aria-labelledby="cal" style={{ marginBottom: 16 }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 id="cal">{noon(`${shown}-15`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="icon-btn" aria-label="Previous month" disabled={shown <= minMonth} onClick={() => setMonth(addMonths(shown, -1))}>‹</button>
            <button type="button" className="icon-btn" aria-label="Next month" disabled={shown >= maxMonth} onClick={() => setMonth(addMonths(shown, 1))}>›</button>
          </div>
        </div>
        <table className="cal">
          <caption className="sr-only">Training days in this month</caption>
          <thead><tr>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <th key={d} scope="col"><span aria-hidden="true">{d[0]}</span><span className="sr-only">{d}</span></th>)}</tr></thead>
          <tbody>
            {grid.map((row, i) => (
              <tr key={i}>
                {row.map((c, k) => (
                  <td key={k}>
                    {c && (
                      <span className={`cal-day c-${c.status}${c.date === j.today ? ' today' : ''}`}>
                        {Number(c.date.slice(8))}
                        {CAL_TEXT[c.status] && <span className="sr-only">, {CAL_TEXT[c.status]}</span>}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="legend" role="list" aria-label="Legend">
          {LEGEND.map((s) => <li key={s}><span className={`cal-day mini c-${s}`} aria-hidden="true" />{CAL_TEXT[s]}</li>)}
        </ul>
      </section>

      <div className="grid two" style={{ marginBottom: 16 }}>
        <section className="card" aria-labelledby="reps">
          <h2 id="reps" style={{ marginBottom: 12 }}>Weekly reps</h2>
          {reps.every((w) => w.total === 0)
            ? <Empty title="Your chart starts with your first set">Finish a set in the phone app and your weekly reps appear here.</Empty>
            : <BarChart title={`Valid reps per week, last ${WEEKS} weeks`} labels={reps.map((w) => short(w.monday))} values={reps.map((w) => w.total)} unit="valid reps" />}
        </section>

        <section className="card stack" aria-labelledby="xp">
          <h2 id="xp">XP and rank</h2>
          {social.error && <ErrorBox message={social.error} retry={social.reload} />}
          {!rank ? (!social.error && <Skeleton h={60} />) : (
            <div className="stack" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 'var(--s-md)', flexWrap: 'nowrap' }}>
                <EmblemTile tier={rank.tier} size={88} />
                <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                  <strong style={{ fontSize: 22 }}>{rank.label}</strong>
                  <span className="muted small">{next ? `${(next.xp - rank.xp).toLocaleString()} XP to ${next.label}` : 'Top rank'}</span>
                </div>
              </div>
              <div className="bar" role="progressbar" aria-label={`Progress to ${next?.label ?? 'top rank'}`} aria-valuenow={toNext} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${toNext}%`, background: 'var(--grad)' }} />
              </div>
              <span className="muted small">{rank.xp.toLocaleString()} XP in total</span>
            </div>
          )}
          {battleXp.error && <ErrorBox message={battleXp.error} retry={battleXp.reload} />}
          {!battleXp.data && !battleXp.error ? <Skeleton h={200} /> : xp.every((w) => w.total === 0)
            ? <Empty title="No XP yet">Workouts and battles in the phone app earn XP. It shows up here week by week.</Empty>
            : <BarChart title={`XP earned per week, last ${WEEKS} weeks`} labels={xp.map((w) => short(w.monday))} values={xp.map((w) => w.total)} unit="XP" />}
        </section>
      </div>

      <section className="card stack" aria-labelledby="body">
        <h2 id="body">Body</h2>
        {!profile.weight_kg ? <Empty title="No weight added">Add your weight and height to see your BMI here.</Empty> : (
          <div className="row" style={{ gap: 32, flexWrap: 'wrap' }}>
            <div className="stack" style={{ gap: 2 }}><span className="label">Weight</span><span className="big">{profile.weight_kg} kg</span></div>
            {profile.height_cm && <div className="stack" style={{ gap: 2 }}><span className="label">Height</span><span className="big">{profile.height_cm} cm</span></div>}
            {bmi !== null && <div className="stack" style={{ gap: 2 }}><span className="label">BMI</span><span className="big">{bmi}</span></div>}
          </div>
        )}
        <p className="muted small" style={{ margin: 0 }}>BMI is a rough guide, not a verdict. A weight chart needs weight history, which isn’t stored yet (needs backend).</p>
      </section>
    </>
  );
}

function Head() { return <div className="head"><h1><PageIcon tab="progress" />Your <em className="serif">progress</em></h1></div>; }

/** Encouraging, never shaming. */
function streakLine(current: number, best: number, paused: boolean) {
  if (paused) return 'Your plan is paused. Your streak waits for you.';
  if (best === 0) return 'Your first streak starts with one finished day.';
  if (current === 0) return `Your best run is ${best} ${best === 1 ? 'day' : 'days'}. A new run starts with your next finished day.`;
  if (current >= best) return 'This is your best run so far. Keep it going.';
  return `${best - current} more ${best - current === 1 ? 'day' : 'days'} to match your best.`;
}

export default function Page() { return <Shell><Progress /></Shell>; }
