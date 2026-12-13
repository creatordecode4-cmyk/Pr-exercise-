'use client';
// Add a friend by username through request_friend. The server finds the player, applies a daily limit, and if they
// already asked you, makes you friends straight away. We report which one happened from the reloaded friend list.
import { requestFriend, type Card } from '@pr/data';
import { useState } from 'react';
import { db, friendly } from '../lib/db';

export function AddFriend({ incoming, onAdded }: { incoming: Card[]; onAdded: () => void }) {
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = username.trim().replace(/^@/, '');
    if (!u) { setMsg({ ok: false, text: 'Type a username first.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const card = await requestFriend(db()!, u);
      const who = card.display_name || `@${u}`;
      setMsg({ ok: true, text: incoming.some((c) => c.id === card.id) ? `You and ${who} are now friends.` : `Friend request sent to ${who}. They can accept it in the phone app.` });
      setUsername('');
      onAdded();
    } catch (err) {
      setMsg({ ok: false, text: friendly(err, navigator.onLine) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={add} noValidate>
      <label className="stack" style={{ gap: 6 }}>
        <span className="label">Their username</span>
        <input id="add-friend" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" autoCapitalize="none" autoCorrect="off" autoComplete="off" maxLength={40} />
      </label>
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Adding…' : 'Add friend'}</button>
      {msg && <p className={msg.ok ? 'banner' : 'banner err'} role={msg.ok ? 'status' : 'alert'} style={{ margin: 0 }}>{msg.text}</p>}
    </form>
  );
}
