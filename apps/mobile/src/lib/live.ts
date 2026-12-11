// Live battle wiring: Supabase Realtime channel "battle:<id>" (private: only the two players, see *_live.sql).
// The channel carries a PREVIEW: presence (who's connected), "ready" pings and tiny rep events.
// The truth goes to the database: rep_events (window-checked by the server) and the server's start time.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { addPeerRep, clockOffset, livePhase, peerLink, toWire, type BattleRow, type ClockSample, type WireRep, referee } from '@pr/core';
import { supabase } from './supabase';

const JOIN_TIMEOUT_MS = 10_000;
const POLL_MS = 2500; // backup for the start signal if a "ready" ping is lost

export type Realtime = 'connecting' | 'ok' | 'failed';

/** 3 round trips to server_now(); the shortest one gives the offset. */
async function measureOffset(): Promise<number | null> {
  const samples: ClockSample[] = [];
  for (let i = 0; i < 3; i++) {
    const sentAt = Date.now();
    const { data, error } = await supabase!.rpc('server_now');
    if (!error && data) samples.push({ sentAt, serverAt: Date.parse(data as string), receivedAt: Date.now() });
  }
  return clockOffset(samples);
}

export function useLiveBattle(battleId: string | null, me: string | undefined) {
  const [battle, setBattle] = useState<BattleRow | null>(null);
  /** undefined while measuring, null if the server clock couldn't be read. */
  const [offset, setOffset] = useState<number | null | undefined>(undefined);
  const [friend, setFriend] = useState('Your friend');
  const [rt, setRt] = useState<Realtime>('connecting');
  const [peer, setPeer] = useState({ present: false, goneSince: null as number | null });
  const [peerReps, setPeerReps] = useState<WireRep[]>([]);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState<string | null>(null);
  const ch = useRef<RealtimeChannel | null>(null);
  const timing = useRef({ startsAt: null as number | null, offset: 0, durationMs: 0 });

  const refresh = useCallback(async () => {
    if (!supabase || !battleId) return;
    const { data, error: e } = await supabase.from('battles').select('*').eq('id', battleId).single<BattleRow>();
    if (e) return setError(e.message);
    setBattle(data);
    setError(null);
  }, [battleId]);

  const opponent = battle && me ? (battle.challenger_id === me ? battle.opponent_id : battle.challenger_id) : null;
  useEffect(() => {
    if (!opponent || !supabase) return;
    supabase.from('profile_cards').select('display_name').eq('id', opponent).maybeSingle()
      .then(({ data }) => { if (data?.display_name) setFriend(data.display_name); });
  }, [opponent]);

  useEffect(() => {
    if (!battleId) return;
    refresh();
    measureOffset().then(setOffset, () => setOffset(null));
  }, [battleId, refresh]);

  useEffect(() => {
    if (!battleId || !me || !supabase) return;
    const c = supabase.channel(`battle:${battleId}`, { config: { private: true, broadcast: { self: false }, presence: { key: me } } });
    ch.current = c;
    const timer = setTimeout(() => setRt((s) => (s === 'connecting' ? 'failed' : s)), JOIN_TIMEOUT_MS);
    c.on('broadcast', { event: 'rep' }, ({ payload }) => {
      const t = timing.current;
      if (t.startsAt === null) return;
      setPeerReps((l) => addPeerRep(l, payload, t.durationMs, Date.now() + t.offset - t.startsAt!));
    })
      .on('broadcast', { event: 'ready' }, () => { refresh(); })
      .on('presence', { event: 'sync' }, () => {
        const present = Object.keys(c.presenceState()).some((k) => k !== me);
        setPeer((p) => ({ present, goneSince: present ? null : p.present ? Date.now() : p.goneSince }));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          setRt('ok');
          c.track({ joined: Date.now() });
          c.send({ type: 'broadcast', event: 'ready', payload: {} }); // "I'm here": the other phone re-reads the battle
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRt((s) => (s === 'ok' ? s : 'failed')); // after a good start, supabase-js rejoins by itself
        }
      });
    return () => { clearTimeout(timer); supabase!.removeChannel(c); ch.current = null; };
  }, [battleId, me, refresh]);

  // Until the server has set the start time, re-read the battle now and then.
  useEffect(() => {
    if (!battle || battle.status === 'live' || !['pending', 'accepted'].includes(battle.status)) return;
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [battle, refresh]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);

  const startsAt = battle?.starts_at ? Date.parse(battle.starts_at) : null;
  const durationMs = (battle?.duration_s ?? 0) * 1000;
  timing.current = { startsAt, offset: offset ?? 0, durationMs };

  /** Mark ready (setup check passed). Returns your session id; the server answers with the start time once both are ready. */
  const ready = useCallback(async (): Promise<string> => {
    const { data, error: e } = await supabase!.rpc('live_ready', { p_battle: battleId });
    if (e) throw new Error(e.message);
    const r = data as { status: BattleRow['status']; starts_at: string | null; session_id: string };
    setBattle((b) => (b ? { ...b, status: r.status, starts_at: r.starts_at } : b));
    ch.current?.send({ type: 'broadcast', event: 'ready', payload: {} });
    return r.session_id;
  }, [battleId]);

  /** A judged rep: stored for the server (window-checked there) and shown to the other phone. Video never leaves the phone. */
  const sendRep = useCallback((sessionId: string, rep: referee.RepEvent) => {
    supabase?.from('rep_events').insert({ session_id: sessionId, ...rep }).then(() => undefined, () => undefined); // re-sent at finish
    ch.current?.send({ type: 'broadcast', event: 'rep', payload: toWire(rep) });
  }, []);

  const convert = useCallback(async () => {
    const { error: e } = await supabase!.rpc('convert_to_async', { p_battle: battleId });
    if (e) throw new Error(e.message);
  }, [battleId]);

  return {
    battle, error, rt, offset, peerReps, friend, refresh, ready, sendRep, convert,
    phase: livePhase(startsAt, now, offset ?? 0, durationMs),
    link: peerLink(peer.present, peer.goneSince, now),
  };
}
