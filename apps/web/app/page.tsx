'use client';
import { addDays, overallRank, sumMeals, taskShare, weekStart } from '@pr/core';
import { loadMeals, loadSocial, midnight, name, taskText } from '@pr/data';
import { BarChart } from '../components/BarChart';
import { Shell } from '../components/Shell';
import { Empty, ErrorBox, Skeleton } from '../components/States';
import { db } from '../lib/db';
import { useLoad } from '../lib/hooks';
import { useJourney } from '../lib/useJourney';
import { useMe } from '../lib/session';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const total = (xp: Record<string, number> | undefined) => Object.values(xp ?? {});

function greeting(h: number) { return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

function Dashboard() {
  const { profile } = useMe();
  const journey = useJourney();
  const social = useLoad(`social:${profile.id}`, () => loadSocial(db()!, profile.id));
  const meals = useLoad(`meals:${profile.id}`, () => loadMeals(db()!, midnight()));
  const j = journey.data, s = social.data;

  const rank = s ? overallRank(total(s.xp[profile.id])) : null;
  const eaten = meals.data ? sumMeals(meals.data).kcal : null;
  const left = j?.targets && eaten !== null ? j.targets.kcal - eaten : null;

  const monday = j ? weekStart(j.today) : null;
  const week = monday ? DAYS.map((_, i) => j!.sets.filter((x) => x.date === addDays(monday, i)).reduce((n, x) => n + x.validReps, 0)) : [];
  const todaySets = j ? j.sets.filter((x) => x.date === j.today) : [];

  const board = s ? [profile.id, ...s.friends.map((f) => f.id)]
    .map((id) => ({ id, who: id === profile.id ? 'You' : name(s.cards[id]), r: overallRank(total(s.xp[id])) }))
    .sort((a, b) => b.r.xp - a.r.xp) : [];

  return (
    <>
      <div className="head">
        <h1>{greeting(new Date().getHours())}, <em className="serif">{profile.display_name || 'athlete'}</em></h1>
        <span className="muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </div>
      {journey.error && <ErrorBox message={journey.error} retry={journey.reload} />}

      <section aria-label="Your stats" className="grid tiles" style={{ marginBottom: 16 }}>
        <Tile label="Rank" loading={social.loading && !s} error={social.error} value={rank?.label} sub={rank ? `${rank.xp.toLocaleString()} XP` : undefined} />
        <Tile label="Streak" loading={journey.loading && !j} value={j ? `${j.streak} day${j.streak === 1 ? '' : 's'}` : undefined} sub={j?.pausedNow ? 'Paused' : 'Planned days in a row'} />
        <Tile label="Form" loading={journey.loading && !j} value={j ? (j.formPct === null ? '—' : `${j.formPct}%`) : undefined} sub={j?.formPct === null ? 'No sets yet' : 'Average of your valid reps'} />
        <Tile label="Calories left" loading={(meals.loading && !meals.data) || (journey.loading && !j)} error={meals.error}
          value={left === null ? (j && !j.targets ? '—' : undefined) : `≈ ${Math.abs(Math.round(left / 10) * 10).toLocaleString()}${left < 0 ? ' over' : ''}`}
          sub={j && !j.targets ? 'Add your weight, height and age' : 'Estimate, not exact'} />
      </section>

      <div className="grid two" style={{ marginBottom: 16 }}>
        <section className="card" aria-labelledby="vol">
          <h2 id="vol" style={{ marginBottom: 12 }}>Weekly volume</h2>
          {!j ? <Skeleton h={220} /> : week.every((v) => v === 0)
            ? <Empty title="No reps this week yet">Sets you finish in the phone app show up here.</Empty>
            : <BarChart title="Valid reps per day, this week" labels={DAYS} values={week} unit="valid reps" />}
        </section>

        <section className="card" aria-labelledby="mission">
          <h2 id="mission" style={{ marginBottom: 12 }}>Today’s mission</h2>
          {!j ? <Skeleton h={160} /> : !j.todayPlan
            ? <Empty title="Rest day">{j.nextDay ? `Next: ${new Date(j.nextDay.date + 'T12:00').toLocaleDateString(undefined, { weekday: 'long' })}.` : 'Your next week is planned on Monday.'}</Empty>
            : (
              <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {j.todayPlan.tasks.map((t, i) => {
                  const pct = Math.round(taskShare(t, todaySets) * 100);
                  return (
                    <li key={i} className="stack" style={{ gap: 6 }}>
                      <div className="row" style={{ justifyContent: 'space-between' }}><span>{taskText(t)}</span><span className="muted">{pct}% done</span></div>
                      <div className="bar" role="progressbar" aria-label={taskText(t)} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                        <span style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--mint)' : 'var(--accent)' }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          <p className="muted" style={{ marginBottom: 0 }}>Ranked reps are counted by the phone camera. Open the phone app to train.</p>
        </section>
      </div>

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
    </>
  );
}

function Tile({ label, value, sub, loading, error }: { label: string; value?: string; sub?: string; loading?: boolean; error?: string | null }) {
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <span className="label">{label}</span>
      {loading ? <Skeleton h={34} label={`Loading ${label}`} /> : error && value === undefined ? <span className="muted">Couldn’t load</span> : <span className="big">{value ?? '—'}</span>}
      {sub && !loading && <span className="muted" style={{ fontSize: 13 }}>{sub}</span>}
    </div>
  );
}

export default function Page() { return <Shell><Dashboard /></Shell>; }
