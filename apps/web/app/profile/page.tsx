'use client';
// Profile and settings: who you are, grouped settings, legal pages, sign out and delete account.
// Every row opens a working form; saves count only when the server confirms them.
import { GOAL_LABELS, isPlaceholderEmail, overallRank, SUPPORT_EMAIL, type Goal } from '@pr/core';
import { loadSocial } from '@pr/data';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { DeleteSheet } from '../../components/profile/DeleteSheet';
import { DetailsSheet } from '../../components/profile/DetailsSheet';
import { FeedbackSheet } from '../../components/profile/FeedbackSheet';
import { GoalsSheet } from '../../components/profile/GoalsSheet';
import { PrefsSheet } from '../../components/profile/PrefsSheet';
import { RankSummary } from '../../components/RankSummary';
import { Shell } from '../../components/Shell';
import { ErrorBox, Skeleton } from '../../components/States';
import { db, friendly } from '../../lib/db';
import { useLoad } from '../../lib/hooks';
import { useMe } from '../../lib/session';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

function Row({ title, sub, onClick, href, danger }: { title: string; sub?: string; onClick?: () => void; href?: string; danger?: boolean }) {
  const body = (
    <>
      <span className="stack" style={{ gap: 2, minWidth: 0 }}>
        <strong style={danger ? { color: 'var(--red)' } : undefined}>{title}</strong>
        {sub && <span className="muted small" style={{ overflowWrap: 'anywhere' }}>{sub}</span>}
      </span>
      <span className="chev" aria-hidden="true">›</span>
    </>
  );
  return <li>{href ? <Link className="list-row" href={href}>{body}</Link> : <button type="button" className="list-row" onClick={onClick}>{body}</button>}</li>;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const id = `g-${title.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="label group-title">{title}</h2>
      <ul className="list" role="list">{children}</ul>
    </section>
  );
}

function Profile() {
  const { session, profile } = useMe();
  const name = profile.display_name || 'Friend';
  const details = useRef<HTMLDialogElement>(null);
  const prefs = useRef<HTMLDialogElement>(null);
  const goals = useRef<HTMLDialogElement>(null);
  const feedback = useRef<HTMLDialogElement>(null);
  const del = useRef<HTMLDialogElement>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const placeholder = isPlaceholderEmail(SUPPORT_EMAIL);
  const social = useLoad(`social:${profile.id}`, () => loadSocial(db()!, profile.id));
  const rank = social.data ? overallRank(Object.values(social.data.xp[profile.id] ?? {})) : null;

  const goalsSub = [profile.goal && (GOAL_LABELS[profile.goal as Goal] ?? cap(profile.goal)), profile.level && cap(profile.level), profile.weight_kg && `${profile.weight_kg} kg`, profile.height_cm && `${profile.height_cm} cm`]
    .filter(Boolean).join(' · ') || 'Goal, level, pace and body stats';

  const signOut = async () => {
    setSigningOut(true); setToast(null);
    const { error } = await db()!.auth.signOut();
    // On success the session listener sends the user to /login. A failed network call still clears this browser's session.
    if (error) { setToast({ ok: false, text: friendly(error, navigator.onLine) }); setSigningOut(false); }
  };

  return (
    <div className="stack" style={{ gap: 'var(--s-lg)', maxWidth: 560 }}>
      <div className="row" style={{ gap: 'var(--s-lg)', flexWrap: 'nowrap' }}>
        <span className="avatar" aria-hidden="true">{initials(name)}</span>
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          <h1 style={{ fontSize: 30, overflowWrap: 'anywhere' }}>{name}</h1>
          <span className="muted small">{[profile.age && `${profile.age} years`, profile.username && `@${profile.username}`].filter(Boolean).join(' · ')}</span>
          <span className="muted small" style={{ overflowWrap: 'anywhere' }}>{session.user.email}</span>
        </div>
      </div>

      <section className="card" aria-label="Your rank">
        {rank ? <RankSummary rank={rank} /> : social.error ? <ErrorBox message={social.error} retry={social.reload} /> : <Skeleton h={72} label="Loading rank" />}
      </section>

      {toast && <p className={toast.ok ? 'banner' : 'banner err'} role={toast.ok ? 'status' : 'alert'} style={{ margin: 0 }}>{toast.text}</p>}

      <Group title="Account">
        <Row title="Personal details" sub="Name, username, email" onClick={() => details.current?.showModal()} />
        <Row title="Preferences" sub="Phone notifications and quiet hours" onClick={() => prefs.current?.showModal()} />
      </Group>

      <Group title="Goals and tracking">
        <Row title="Goals and body stats" sub={goalsSub} onClick={() => goals.current?.showModal()} />
      </Group>

      <Group title="Support and legal">
        <Row title="Privacy policy" sub="What we store and why (draft)" href="/privacy/" />
        <Row title="Terms of use" sub="The rules, in plain words (draft)" href="/terms/" />
        <Row title="Send feedback" sub="Tell us what to fix or build" onClick={() => feedback.current?.showModal()} />
        {placeholder
          ? <li className="list-row" style={{ cursor: 'default' }}><span className="stack" style={{ gap: 2 }}><strong>Support email</strong><span className="muted small">Not set up yet. Please use Send feedback for now.</span></span></li>
          : <Row title="Support email" sub={SUPPORT_EMAIL} href={`mailto:${SUPPORT_EMAIL}`} />}
      </Group>

      <Group title="Account actions">
        <li><button type="button" className="list-row" onClick={signOut} disabled={signingOut}><strong>{signingOut ? 'Signing out…' : 'Sign out'}</strong></button></li>
        <Row title="Delete account" sub="Removes your account and data for good" danger onClick={() => del.current?.showModal()} />
      </Group>

      <DetailsSheet ref={details} onSaved={(text) => setToast({ ok: true, text })} />
      <PrefsSheet ref={prefs} />
      <GoalsSheet ref={goals} onSaved={(text) => setToast({ ok: true, text })} />
      <FeedbackSheet ref={feedback} />
      <DeleteSheet ref={del} />
    </div>
  );
}

export default function Page() { return <Shell><Profile /></Shell>; }
