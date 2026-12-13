'use client';
// Delete account: the delete-account Edge Function (the same one the phone app calls). It runs on the server with the
// service key; the website only sends the user's own sign-in token and a typed "DELETE". Done only on { ok: true }.
import { deleteAccount } from '@pr/data';
import { forwardRef, useState } from 'react';
import { db, friendly } from '../../lib/db';
import { Sheet } from '../Sheet';

export const DeleteSheet = forwardRef<HTMLDialogElement>(function DeleteSheet(_, ref) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = confirm.trim() === 'DELETE';

  const del = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setError(null);
    try {
      await deleteAccount(db()!);
      // The account is gone on the server; drop this browser's session too. The guard then shows the login page.
      await db()!.auth.signOut({ scope: 'local' }).catch(() => {});
      location.replace('/login/');
    } catch (err) {
      setError(friendly(err, navigator.onLine));
      setBusy(false);
    }
  };

  return (
    <Sheet ref={ref} id="delete-title" title="Delete account" onClose={() => { setConfirm(''); setError(null); }}>
      <form className="stack" onSubmit={del} noValidate>
        <p className="banner err" style={{ margin: 0 }}>
          This deletes your account, workouts, ranks, meals, stored food photos, friends and battles (your friends lose those
          battles too). It cannot be undone.
        </p>
        <label className="stack" style={{ gap: 4 }}>
          <span className="label">Type DELETE to confirm</span>
          <input value={confirm} autoCapitalize="characters" autoCorrect="off" autoComplete="off" onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && <p className="banner err" role="alert" style={{ margin: 0 }}>Not deleted: {error}</p>}
        <button type="submit" className="danger" disabled={!ready || busy}>{busy ? 'Deleting…' : 'Delete forever'}</button>
      </form>
    </Sheet>
  );
});
