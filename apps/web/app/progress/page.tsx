'use client';
// STUB (Phase 1): the Progress tab exists so the bottom bar is complete. Streak, badges and charts arrive in Phase 3.
import { Shell } from '../../components/Shell';
import { Empty } from '../../components/States';

function Progress() {
  return (
    <>
      <div className="head"><h1>Your <em className="serif">progress</em></h1></div>
      <div className="card">
        <Empty title="Progress charts are on the way">Streak, badges, XP history and weekly reps will show here in the next update. Your Home tab already shows this week.</Empty>
      </div>
    </>
  );
}

export default function Page() { return <Shell><Progress /></Shell>; }
