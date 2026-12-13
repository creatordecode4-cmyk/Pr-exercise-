'use client';
// The "+" sheet. A native <dialog>: focus stays inside, Esc closes, the page behind is inert.
// Each action says honestly where it happens. "Start workout" opens the same explanation as Home (the camera referee runs
// in the phone app). Adding meals and sending challenges run in the phone app today, so those link to where you can see
// that data. Revisit when the web can log meals (log_meal RPC) / send challenges (send_challenge RPC).
import Link from 'next/link';
import { forwardRef, useRef } from 'react';
import { ExplainDialog, WORKOUT } from './Explain';
import { ChallengeIcon, FoodIcon, WorkoutIcon } from './Icons';


const ACTIONS = [
  { href: '/nutrition/', icon: FoodIcon, title: 'Log food', note: 'See today’s meals and calories. Adding a meal works in the phone app for now.' },
  { href: '/arena/', icon: ChallengeIcon, title: 'Challenge a friend', note: 'See your friends and battle results. Challenges are sent from the phone app for now.' },
];

export const QuickSheet = forwardRef<HTMLDialogElement>(function QuickSheet(_, ref) {
  const close = () => (ref as React.RefObject<HTMLDialogElement | null>).current?.close();
  const explain = useRef<HTMLDialogElement>(null);
  return (
    <>
    <dialog
      ref={ref} className="sheet" aria-labelledby="sheet-title"
      // A click on the dimmed area outside the panel closes the sheet.
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div className="sheet-panel">
        <div className="sheet-grip" aria-hidden="true" />
        <h2 id="sheet-title">Quick actions</h2>
        <ul className="list" role="list">
          <li>
            <button type="button" className="list-row" aria-haspopup="dialog" onClick={() => { close(); explain.current?.showModal(); }}>
              <span className="list-icon"><WorkoutIcon /></span>
              <span className="stack" style={{ gap: 2 }}>
                <strong>Start workout</strong>
                <span className="muted small">The camera referee counts your reps in the phone app.</span>
              </span>
            </button>
          </li>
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
    <ExplainDialog ref={explain} copy={WORKOUT} />
    </>
  );
});
