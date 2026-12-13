'use client';
// Phase 1: the minimum a phone user needs once the sidebar is gone (who am I, privacy, sign out).
// Phase 4 adds grouped settings, editing goal and body stats, and account deletion.
import Link from 'next/link';
import { Shell } from '../../components/Shell';
import { db } from '../../lib/db';
import { useMe } from '../../lib/session';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

function Profile() {
  const { session, profile } = useMe();
  const name = profile.display_name || 'Friend';
  return (
    <div className="stack" style={{ gap: 'var(--s-lg)', maxWidth: 560 }}>
      <div className="row" style={{ gap: 'var(--s-lg)' }}>
        <span className="avatar" aria-hidden="true">{initials(name)}</span>
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          <h1 style={{ fontSize: 30, overflowWrap: 'anywhere' }}>{name}</h1>
          <span className="muted small" style={{ overflowWrap: 'anywhere' }}>{session.user.email}</span>
        </div>
      </div>
      <ul className="list" role="list">
        <li><Link className="list-row" href="/privacy/"><span className="stack" style={{ gap: 2 }}><strong>Privacy policy</strong><span className="muted small">What we store and why</span></span></Link></li>
      </ul>
      <button type="button" onClick={() => db()!.auth.signOut()}>Sign out</button>
    </div>
  );
}

export default function Page() { return <Shell><Profile /></Shell>; }
