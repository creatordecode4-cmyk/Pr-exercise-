'use client';
// Name and username. Validated like the database (parseDetails), saved with the user's own session.
import { saveDetails } from '@pr/data';
import { forwardRef, useState } from 'react';
import { db, friendly } from '../../lib/db';
import { useMe } from '../../lib/session';
import { Sheet } from '../Sheet';

export const DetailsSheet = forwardRef<HTMLDialogElement, { onSaved: (t: string) => void }>(function DetailsSheet({ onSaved }, ref) {
  const { session, profile, reload } = useMe();
  const [name, setName] = useState(profile.display_name ?? '');
  const [username, setUsername] = useState(profile.username ?? '');
  const [errors, setErrors] = useState<Partial<Record<'name' | 'username' | 'form', string>>>({});
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const errs = await saveDetails(db()!, profile.id, { name, username });
      setErrors(errs ?? {});
      if (!errs) { (ref as React.RefObject<HTMLDialogElement | null>).current?.close(); reload(); onSaved('Personal details saved.'); }
    } catch (err) {
      setErrors({ form: friendly(err, navigator.onLine) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet ref={ref} id="details-title" title="Personal details">
      <form className="stack" onSubmit={save} noValidate>
        <label className="stack" style={{ gap: 4 }}>
          <span className="label">Name</span>
          <input value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} aria-invalid={errors.name ? true : undefined} />
          {errors.name && <span className="field-err">{errors.name}</span>}
        </label>
        <label className="stack" style={{ gap: 4 }}>
          <span className="label">Username</span>
          <input value={username} maxLength={21} autoCapitalize="none" autoCorrect="off" autoComplete="off" onChange={(e) => setUsername(e.target.value)} aria-invalid={errors.username ? true : undefined} />
          <span className="muted small">Friends add you by this. 3 to 20 letters, numbers or _.</span>
          {errors.username && <span className="field-err">{errors.username}</span>}
        </label>
        <div className="stack" style={{ gap: 4 }}>
          <span className="label">Email</span>
          <span style={{ overflowWrap: 'anywhere' }}>{session.user.email}</span>
          <span className="muted small">Changing your email isn’t on the website yet.</span>
        </div>
        {errors.form && <p className="banner err" role="alert" style={{ margin: 0 }}>{errors.form}</p>}
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
      </form>
    </Sheet>
  );
});
