'use client';
// STUB (Phase 2): weekly reps moved here from Home. Streak, badges and XP history arrive in Phase 3.
import { addDays, weekStart } from '@pr/core';
import { BarChart } from '../../components/BarChart';
import { Shell } from '../../components/Shell';
import { Empty, ErrorBox, Skeleton } from '../../components/States';
import { useJourney } from '../../lib/useJourney';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function Progress() {
  const journey = useJourney();
  const j = journey.data;
  const monday = j ? weekStart(j.today) : null;
  const week = monday ? DAYS.map((_, i) => j!.sets.filter((x) => x.date === addDays(monday, i)).reduce((n, x) => n + x.validReps, 0)) : [];
  return (
    <>
      <div className="head"><h1>Your <em className="serif">progress</em></h1></div>
      {journey.error && <ErrorBox message={journey.error} retry={journey.reload} />}
      <section className="card" aria-labelledby="vol" style={{ marginBottom: 16 }}>
        <h2 id="vol" style={{ marginBottom: 12 }}>Weekly volume</h2>
        {!j ? <Skeleton h={220} /> : week.every((v) => v === 0)
          ? <Empty title="No reps this week yet">Sets you finish in the phone app show up here.</Empty>
          : <BarChart title="Valid reps per day, this week" labels={DAYS} values={week} unit="valid reps" />}
      </section>
      <div className="card">
        <Empty title="More charts are on the way">Badges and XP history will show here in the next update.</Empty>
      </div>
    </>
  );
}

export default function Page() { return <Shell><Progress /></Shell>; }
