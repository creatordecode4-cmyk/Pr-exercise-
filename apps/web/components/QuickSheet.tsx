'use client';
// The "+" sheet. A native <dialog>: focus stays inside, Esc closes, the page behind is inert.
// "Start workout" opens the exercise library (camera referee in the browser). "Log food" and "Challenge a friend"
// open their forms on the Nutrition and Arena pages (#log / #challenge, or an event when you're already there).
import Link from 'next/link';
import { forwardRef } from 'react';
import { ChallengeIcon, FoodIcon, WorkoutIcon } from './Icons';


const ACTIONS = [
  { href: '/workout/', open: 'workout', icon: WorkoutIcon, title: 'Start workout', note: 'Pick an exercise. Your camera counts and checks your reps.' },
  { href: '/nutrition/#log', open: 'log', icon: FoodIcon, title: 'Log food', note: 'Search common foods and log a meal.' },
  { href: '/arena/#challenge', open: 'challenge', icon: ChallengeIcon, title: 'Challenge a friend', note: 'Send it here. You both play it in the phone app.' },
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
          {ACTIONS.map(({ href, open, icon: Icon, title, note }) => (
            <li key={title}>
              <Link href={href} className="list-row" onClick={() => { close(); if (location.pathname === href.split('#')[0]) dispatchEvent(new CustomEvent('pr:open', { detail: open })); }}>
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
