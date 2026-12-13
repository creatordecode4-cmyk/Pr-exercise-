'use client';
// Message to the team through send_feedback (5 a day). Shown as sent only when the server accepted it.
import { sendFeedback } from '@pr/data';
import { forwardRef, useState } from 'react';
import { db, friendly } from '../../lib/db';
import { Sheet } from '../Sheet';

export const FeedbackSheet = forwardRef<HTMLDialogElement>(function FeedbackSheet(_, ref) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!text.trim()) { setNote({ ok: false, text: 'Write a message first.' }); return; }
    setBusy(true); setNote(null);
    try {
      await sendFeedback(db()!, text, 'web');
      setText('');
      setNote({ ok: true, text: 'Thanks! We read every message.' });
    } catch (err) {
      setNote({ ok: false, text: friendly(err, navigator.onLine) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet ref={ref} id="feedback-title" title="Send feedback">
      <form className="stack" onSubmit={send} noValidate>
        <label className="stack" style={{ gap: 4 }}>
          <span className="label">What should we fix or build?</span>
          <textarea value={text} maxLength={2000} rows={5} onChange={(e) => setText(e.target.value)} />
          <span className="muted small">Please don’t include personal details. Up to 5 messages a day.</span>
        </label>
        {note && <p className={note.ok ? 'banner' : 'banner err'} role={note.ok ? 'status' : 'alert'} style={{ margin: 0 }}>{note.text}</p>}
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send feedback'}</button>
      </form>
    </Sheet>
  );
});
