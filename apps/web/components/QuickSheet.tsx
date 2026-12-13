'use client';
// The "+" sheet. A native <dialog>: focus stays inside, Esc closes, the page behind is inert.
// Each action says honestly where it happens: workouts (camera referee), adding meals and sending challenges run in the
// phone app today; the web links to where you can see that part. Revisit when the web can log meals / send challenges.
import Link from 'next/link';
import { forwardRef } from 'react';
import { ChallengeIcon, FoodIcon, WorkoutIcon } from './Icons';

const ACTIONS = [
  { href: '/', icon: WorkoutIcon, title: 'Start workout', note: 'See today’s plan. The workout itself runs in the phone app: its camera counts your reps.' },
  { href: '/nutrition/', icon: FoodIcon, title: 'Log food', note: 'See today’s meals and calories. Adding a meal works in the phone app for now.' },
  { href: '/arena/', icon: ChallengeIcon, title: 'Challenge a friend', note: 'See your friends and battle results. Challenges are sent from the phone app for now.' },
];

export const QuickSheet = forwardRef<HTMLDialogElement>(function QuickSheet(_, ref) {
  const close = () => (ref as React.RefObject<HTMLDialogElement | null>).current?.close();
  return (
    <dialog
      ref={ref} className="sheet" aria-labelledby="sheet-title"
      // A click on the dimmed area outside the panel closes the sheet.
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div className="sheet-panel">
        <div className="sheet-grip" aria-hidden="true" />
        <h2 id="sheet-title">Quick actions</h2>
        <ul className="list" role="list">
          {ACTIONS.map(({ href, icon: Icon, title, note }) => (
            <li key={title}>
              <Link href={href} className="list-row" onClick={close}>
                <span className="list-icon"><Icon /></span>
                <span className="stack" style={{ gap: 2 }}>
                  <strong>{title}</strong>
                  <span className="muted small">{note}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <button type="button" className="sheet-close" onClick={close}>Close</button>
      </div>
    </dialog>
  );
});
