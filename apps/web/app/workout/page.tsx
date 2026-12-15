'use client';
// Start workout: the home-workout library, grouped by category. Each exercise says what it needs and whether the
// camera can judge it (fully or best effort; manual-only ones are hidden, see HIDE_MANUAL_ONLY). Sets that didn't reach the server are offered here.
import { byCategory, SAFETY_NOTE } from '@pr/core';
import { saveCameraSet } from '@pr/data';
import Link from 'next/link';
import { useState } from 'react';
import { Shell } from '../../components/Shell';
import { CameraTag } from '../../components/workout/CameraTag';
import { db, friendly } from '../../lib/db';
import { listPending, removePending, type PendingSet } from '../../lib/referee/feedback';

const EQUIP = { none: 'No equipment', bar: 'Bar', chair: 'Chair or bench' } as const;

function Pending() {
  // Shell renders this only on the client, after sign-in, so localStorage is there on the first render.
  const [list, setList] = useState<PendingSet[]>(() => listPending(localStorage));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!list.length) return null;
  const retry = async () => {
    setBusy(true); setMsg(null);
    let failed = 0;
    for (const set of list) {
      try { await saveCameraSet(db()!, set); removePending(localStorage, set.sessionId); }
      catch (e) { failed++; setMsg(`Not saved yet: ${friendly(e, navigator.onLine)}`); }
    }
    setList(listPending(localStorage));
    if (!failed) setMsg('All sets saved.');
    setBusy(false);
  };
  return (
    <section className="banner stack" aria-labelledby="pending" style={{ gap: 8 }}>
      <strong id="pending">{list.length === 1 ? '1 set' : `${list.length} sets`} not saved yet</strong>
      <span className="small">{list.map((s) => `${s.exerciseName} (${s.reps.filter((r) => r.valid).length} reps)`).join(', ')}. Kept on this device.</span>
      <button type="button" onClick={retry} disabled={busy}>{busy ? 'Saving…' : 'Save now'}</button>
      {msg && <span className="small" role="status">{msg}</span>}
    </section>
  );
}

function Library() {
  return (
    <div className="stack" style={{ gap: 'var(--s-lg)', maxWidth: 720 }}>
      <div className="stack" style={{ gap: 4 }}>
        <span className="label">Home workout</span>
        <h1 style={{ margin: 0 }}>Start <em className="serif">workout</em></h1>
        <p className="muted small" style={{ margin: 0 }}>Pick an exercise. “Camera” ones are counted and checked by your camera, on this device. {SAFETY_NOTE}</p>
      </div>
      <Pending />
      {byCategory().map((c) => (
        <section key={c.id} className="stack" aria-labelledby={`cat-${c.id}`} style={{ gap: 'var(--s-sm)' }}>
          <h2 id={`cat-${c.id}`} className="group-title" style={{ margin: 0 }}>{c.name}</h2>
          <ul className="list" role="list">
            {c.items.map((e) => (
              <li key={e.id}>
                <Link href={`/workout/${e.id}/`} className="list-row">
                  <span className="stack" style={{ gap: 4, minWidth: 0 }}>
                    <strong>{e.name}</strong>
                    <span className="muted small">{e.difficulty} · {EQUIP[e.equipment]} · {e.muscles.slice(0, 2).join(', ')}</span>
                  </span>
                  <span style={{ marginLeft: 'auto' }}><CameraTag ex={e} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function Page() { return <Shell><Library /></Shell>; }
