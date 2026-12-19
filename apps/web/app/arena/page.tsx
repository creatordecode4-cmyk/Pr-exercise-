'use client';
// Battle Arena on the web: add friends, send challenges (played in the phone app), and REPLAY judged battles from
// rep events. No camera and no video here: the camera referee runs in the phone app, and video never leaves that phone.
import { useEffect, useRef, useState } from 'react';
import { AddFriend } from '../../components/AddFriend';
import { ChallengeSheet } from '../../components/Challenge';
import { openOn } from '../../components/Sheet';
import { battleState, opponentOf, overallRank, replayAt, stateText, type BattleRow, type ReplayRep } from '@pr/core';
import { exerciseName, loadReplay, loadSocial, name } from '@pr/data';
import { RankSummary } from '../../components/RankSummary';
import { Shell } from '../../components/Shell';
import { Empty, ErrorBox, Skeleton } from '../../components/States';
import { db } from '../../lib/db';
import { useLoad } from '../../lib/hooks';
import { useMe } from '../../lib/session';
import { PageIcon } from '../../components/Icons';

const JUDGED = ['done', 'flagged'];
const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function Arena() {
  const { profile } = useMe();
  const social = useLoad(`social:${profile.id}`, () => loadSocial(db()!, profile.id));
  const [pick, setPick] = useState<string | null>(null);
  const s = social.data;
  const judged = s?.battles.filter((b) => JUDGED.includes(b.status)) ?? [];
  const open = s ? s.battles.length - judged.length : 0;
  const battle = judged.find((b) => b.id === pick) ?? judged[0] ?? null;
  const rank = s ? overallRank(Object.values(s.xp[profile.id] ?? {})) : null;
  const sheet = useRef<HTMLDialogElement>(null);
  const [sent, setSent] = useState<string | null>(null);
  useEffect(() => openOn('challenge', () => sheet.current?.showModal()), []);

  return (
    <>
      <div className="head">
        <h1><PageIcon tab="battle" />Battle <em className="serif">Arena</em></h1>
        <span className="muted">Friends, challenges and replays of your battles.</span>
      </div>
      <p className="banner" role="note">
        Battles are played in the PR Exercise phone app, where the camera referee counts your reps. Here you can add friends,
        send challenges and watch replays. Replays are drawn from the referee’s rep log: video never leaves the phone that recorded it.
      </p>
      {social.error && <ErrorBox message={social.error} retry={social.reload} />}
      {sent && <p className="banner" role="status">{sent}</p>}
      {rank && <section className="card" aria-label="Your rank" style={{ marginBottom: 16 }}><RankSummary rank={rank} /></section>}
      <div className="grid two" style={{ marginBottom: 16 }}>
        <section className="card stack" aria-labelledby="friends">
          <h2 id="friends">Friends</h2>
          {!s ? (!social.error && <Skeleton h={60} label="Loading friends" />) : (
            <>
              {s.friends.length ? <p style={{ margin: 0 }}>{s.friends.map((f) => name(f)).join(', ')}</p>
                : <p className="muted" style={{ margin: 0 }}>No friends yet. Add one by username to start battling.</p>}
              {s.outgoing.length > 0 && <p className="muted small" style={{ margin: 0 }}>Waiting for: {s.outgoing.map((f) => name(f)).join(', ')}</p>}
              {s.incoming.length > 0 && <p className="muted small" style={{ margin: 0 }}>Asked you: {s.incoming.map((f) => name(f)).join(', ')}. Add them back below to accept.</p>}
              <button type="button" className="primary" aria-haspopup="dialog" onClick={() => sheet.current?.showModal()}>Challenge a friend</button>
            </>
          )}
        </section>
        <section className="card stack" aria-labelledby="addf">
          <h2 id="addf">Add a friend</h2>
          {s && <AddFriend incoming={s.incoming} onAdded={social.reload} />}
        </section>
      </div>
      <ChallengeSheet ref={sheet} friends={s?.friends ?? []} onSent={(t) => { setSent(t); social.reload(); }} />
      {!s ? (!social.error && <Skeleton h={320} label="Loading battles" />) : !judged.length
        ? <div className="card"><Empty title="No finished battles yet">{open ? `${open} battle${open === 1 ? ' is' : 's are'} still open. Play them in the phone app; replays show up here once judged.` : 'Send a challenge above. You both play it in the phone app; the replay shows up here once it’s judged.'}</Empty></div>
        : (
          <>
            <div className="row" role="group" aria-label="Choose a battle" style={{ marginBottom: 16 }}>
              {judged.slice(0, 8).map((b) => (
                <button key={b.id} aria-pressed={b.id === battle!.id} onClick={() => setPick(b.id)}>
                  {name(s.cards[opponentOf(b, profile.id)])} · {exerciseName(b.exercise_id)}
                </button>
              ))}
            </div>
            <Replay key={battle!.id} battle={battle!} me={profile.id} them={name(s.cards[opponentOf(battle!, profile.id)])} />
          </>
        )}
    </>
  );
}

function Replay({ battle, me, them }: { battle: BattleRow; me: string; them: string }) {
  const data = useLoad(`replay:${battle.id}`, () => loadReplay(db()!, battle.id));
  const dur = battle.duration_s * 1000;
  const [t, setT] = useState(dur); // open on the final result; Play replays from 0
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = (now: number) => {
      const dt = last.current === null ? 0 : now - last.current;
      last.current = now;
      setT((x) => {
        const n = Math.min(dur, x + dt * speed);
        if (n >= dur) setPlaying(false);
        return n;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); last.current = null; };
  }, [playing, speed, dur]);

  if (data.error) return <ErrorBox message={data.error} retry={data.reload} />;
  if (!data.data) return <Skeleton h={320} label="Loading replay" />;
  const { reps } = data.data;
  const opp = opponentOf(battle, me);
  // eslint-disable-next-line react-hooks/purity -- "now" only labels open/expired; a re-render showing a newer time is fine
  const outcome = stateText(battleState(battle, me, Date.now()), them);
  const untimed = reps.filter((r) => r.at_ms === null).length;
  const log = reps.filter((r) => r.at_ms === null || r.at_ms <= t).sort((a, b) => (a.at_ms ?? 1e12) - (b.at_ms ?? 1e12));

  return (
    <>
      <div className="arena" style={{ marginBottom: 16 }}>
        <Panel who="You" cls="you" side={replayAt(reps, me, t)} />
        <div className="card timer">
          <span className="label">{exerciseName(battle.exercise_id)} · {battle.duration_s}s</span>
          <span className="big" role="timer" aria-label={`Replay time left ${clock(dur - t)}`}>{clock(dur - t)}</span>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="primary" onClick={() => { if (t >= dur) setT(0); setPlaying(!playing); }}>{playing ? 'Pause' : t >= dur ? 'Replay' : 'Play'}</button>
            <button onClick={() => { setPlaying(false); setT(dur); }}>Skip to end</button>
          </div>
          <div className="row" role="group" aria-label="Replay speed" style={{ justifyContent: 'center' }}>
            {[1, 2, 4].map((x) => <button key={x} aria-pressed={speed === x} onClick={() => setSpeed(x)}>{x}×</button>)}
          </div>
          <strong aria-live="polite">{t >= dur ? outcome : 'Replaying…'}</strong>
        </div>
        <Panel who={them} cls="them" side={replayAt(reps, opp, t)} />
      </div>

      <section className="card" aria-labelledby="log">
        <h2 id="log" style={{ marginBottom: 12 }}>Referee log</h2>
        {untimed > 0 && <p className="muted">{untimed} rep{untimed === 1 ? ' was' : 's were'} recorded before rep timing existed; listed without a time and left out of the panels.</p>}
        {!log.length ? <Empty title={reps.length ? 'No reps yet at this point' : 'No reps were logged in this battle'} /> : (
          <div className="scroll">
            <table>
              <caption className="sr-only">Every rep the referee judged, in time order</caption>
              <thead><tr><th scope="col">Time</th><th scope="col">Player</th><th scope="col" className="num">Rep</th><th scope="col">Result</th><th scope="col" className="num">Form</th><th scope="col">Note</th></tr></thead>
              <tbody>
                {log.map((r) => <LogRow key={r.user_id + r.rep_no} r={r} who={r.user_id === me ? 'You' : them} />)}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Panel({ who, cls, side }: { who: string; cls: string; side: ReturnType<typeof replayAt> }) {
  return (
    <section className={`card panel ${cls}`} aria-label={`${who}: replay panel`}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{who}</strong><span className="label">Replay · no video</span>
      </div>
      <div>
        <div className="big" style={{ fontSize: 72 }}>{side.valid}</div>
        <div className="muted">valid reps of {side.attempts}</div>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <div><span className="label">Form </span><strong>{side.formPct === null ? '—' : `${side.formPct}%`}</strong></div>
        <div className="row" style={{ gap: 6 }} aria-label="Latest faults">
          {side.faults.length ? side.faults.map((f) => <span key={f} className="chip">{f}</span>) : <span className="muted">No faults</span>}
        </div>
      </div>
    </section>
  );
}

function LogRow({ r, who }: { r: ReplayRep; who: string }) {
  return (
    <tr>
      <td>{r.at_ms === null ? '—' : `${(r.at_ms / 1000).toFixed(1)} s`}</td>
      <th scope="row">{who}</th>
      <td className="num">{r.rep_no}</td>
      <td style={{ color: r.valid ? 'var(--mint)' : 'var(--red)', fontWeight: 700 }}>{r.valid ? '✓ Valid' : '✕ No rep'}</td>
      <td className="num">{Math.round(r.form_score * 100)}%</td>
      <td>{r.reason ?? ''}</td>
    </tr>
  );
}

export default function Page() { return <Shell><Arena /></Shell>; }
