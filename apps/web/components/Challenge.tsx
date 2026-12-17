'use client';
// Send a turn-based ranked challenge through send_challenge (the server checks you're friends, the exercise is one of
// MATCH_CAMERA_EXERCISES, the time and a daily limit).
// The battle itself is played in the phone app: the camera referee counts the reps there. The UI says so before
// and after sending. Live (together-now) battles stay phone-only.
import { BATTLE_SECONDS, EXPIRY_HOURS, isBetaMatchExercise, MATCH_CAMERA_COPY, MATCH_UPLOAD_COPY, matchExercises } from '@pr/core';
import { name, sendChallenge, type Card } from '@pr/data';
import { forwardRef, useState } from 'react';
import { db, friendly } from '../lib/db';
import { Sheet } from './Sheet';

const EXERCISES = matchExercises();

export const ChallengeSheet = forwardRef<HTMLDialogElement, { friends: Card[]; onSent: (text: string) => void }>(function ChallengeSheet({ friends, onSent }, ref) {
  const [friend, setFriend] = useState<string | null>(null);
  const [exercise, setExercise] = useState(EXERCISES[0].id);
  const [seconds, setSeconds] = useState<number>(BATTLE_SECONDS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picked = friends.find((f) => f.id === friend) ?? friends[0] ?? null;

  const send = async () => {
    if (!picked || busy) return;
    setBusy(true); setError(null);
    try {
      await sendChallenge(db()!, picked.id, exercise, seconds);
      (ref as React.RefObject<HTMLDialogElement | null>).current?.close();
      onSent(`Challenge sent to ${name(picked)}. Your turn first: open the PR Exercise phone app, go to Battle and play your set before it expires (${EXPIRY_HOURS} hours). Then ${name(picked)} plays theirs.`);
    } catch (e) {
      setError(friendly(e, navigator.onLine));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet ref={ref} id="challenge-title" title="Challenge a friend">
      <p className="banner" role="note" style={{ margin: 0 }}>
        You send the challenge here. You both play it in the PR Exercise phone app. {MATCH_CAMERA_COPY} {MATCH_UPLOAD_COPY}
      </p>
      {!friends.length ? (
        <p style={{ margin: 0 }}>Battles are with friends. Add one by username first (Add a friend, on this page).</p>
      ) : (
        <>
          <fieldset className="stack" style={{ gap: 8 }}>
            <legend className="label">Friend</legend>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {friends.map((f) => <button key={f.id} type="button" aria-pressed={f.id === picked?.id} onClick={() => setFriend(f.id)}>{name(f)}</button>)}
            </div>
          </fieldset>
          <fieldset className="stack" style={{ gap: 8 }}>
            <legend className="label">Exercise</legend>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {EXERCISES.map((e) => (
                <button key={e.id} type="button" aria-pressed={e.id === exercise} onClick={() => setExercise(e.id)}>
                  {e.name}{isBetaMatchExercise(e.id) && <span className="tag beta" style={{ marginLeft: 6 }}>Beta</span>}
                </button>
              ))}
            </div>
            {isBetaMatchExercise(exercise) && <p className="muted small" style={{ margin: 0 }}>Pull-up matches are in Beta: the camera count is less sure.</p>}
          </fieldset>
          <fieldset className="stack" style={{ gap: 8 }}>
            <legend className="label">Time</legend>
            <div className="row" style={{ gap: 8 }}>
              {BATTLE_SECONDS.map((s) => <button key={s} type="button" aria-pressed={s === seconds} onClick={() => setSeconds(s)}>{s} s</button>)}
            </div>
          </fieldset>
          {error && <p className="banner err" role="alert" style={{ margin: 0 }}>Couldn’t send: {error}</p>}
          <button type="button" className="primary" disabled={busy || !picked} onClick={send}>
            {busy ? 'Sending…' : `Send to ${picked ? name(picked) : '…'}`}
          </button>
        </>
      )}
    </Sheet>
  );
});
