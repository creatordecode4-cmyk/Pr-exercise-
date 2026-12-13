'use client';
// Phone notification settings (notification_prefs), the same row the phone app edits. Each change is saved at once;
// it shows only after the server confirms, and rolls back if the save fails.
import { PUSH_KINDS, PUSH_LABELS, type PushPrefs } from '@pr/core';
import { loadPushPrefs, savePushPrefs } from '@pr/data';
import { forwardRef, useState } from 'react';
import { db, friendly } from '../../lib/db';
import { useLoad } from '../../lib/hooks';
import { useMe } from '../../lib/session';
import { Sheet } from '../Sheet';

const QUIET = [{ label: 'Off', s: 0, e: 0 }, { label: '21–07', s: 21, e: 7 }, { label: '22–08', s: 22, e: 8 }, { label: '23–09', s: 23, e: 9 }];
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };

export const PrefsSheet = forwardRef<HTMLDialogElement>(function PrefsSheet(_, ref) {
  const { profile } = useMe();
  const loaded = useLoad(`prefs:${profile.id}`, () => loadPushPrefs(db()!, profile.id));
  const [mine, setMine] = useState<PushPrefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const p = mine ?? loaded.data;

  const save = async (patch: Partial<PushPrefs>) => {
    if (!p || busy) return;
    const next = { ...p, ...patch, tz: tz() };
    setBusy(true); setNote(null);
    try {
      await savePushPrefs(db()!, profile.id, next);
      setMine(next);
      setNote({ ok: true, text: 'Saved.' });
    } catch (e) {
      setNote({ ok: false, text: `Not saved: ${friendly(e, navigator.onLine)}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet ref={ref} id="prefs-title" title="Preferences">
      <p className="muted small" style={{ margin: 0 }}>Push notifications go to the PR Exercise phone app. Turn them on in the app first; these settings choose which ones you get.</p>
      {loaded.error && !p && <p className="banner err" role="alert" style={{ margin: 0 }}>{loaded.error}</p>}
      {p && (
        <>
          <fieldset className="stack" style={{ gap: 8 }}>
            <legend className="label">Notify me when</legend>
            {PUSH_KINDS.map((k) => (
              <label key={k} className="switch-row">
                <span>{PUSH_LABELS[k]}</span>
                <input type="checkbox" role="switch" checked={p[k]} disabled={busy} onChange={(e) => save({ [k]: e.target.checked })} />
              </label>
            ))}
          </fieldset>
          <fieldset className="stack" style={{ gap: 8 }}>
            <legend className="label">Quiet hours (your time)</legend>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {QUIET.map((q) => (
                <button key={q.label} type="button" disabled={busy} aria-pressed={p.quiet_start === q.s && p.quiet_end === q.e}
                  onClick={() => save({ quiet_start: q.s, quiet_end: q.e })}>{q.label}</button>
              ))}
            </div>
            <span className="muted small">During quiet hours messages wait until morning.</span>
          </fieldset>
        </>
      )}
      {note && <p className={note.ok ? 'banner' : 'banner err'} role={note.ok ? 'status' : 'alert'} style={{ margin: 0 }}>{note.text}</p>}
    </Sheet>
  );
});
