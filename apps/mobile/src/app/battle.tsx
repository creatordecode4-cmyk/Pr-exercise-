// 1v1 Battle: inbox, pick a friend + exercise + time, send. Every battle is a ranked camera match: only
// MATCH_CAMERA_EXERCISES can be picked (the server refuses the rest).
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BATTLE_RULES, BATTLE_SECONDS, battleState, isBetaMatchExercise, MATCH_CAMERA_COPY, MATCH_UPLOAD_COPY, matchExercises, opponentOf, rankFromXp, stateText, timeLeft, type BattleRow } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { Chip } from '../components/Chip';
import { useAuth } from '../lib/auth';
import { exerciseName } from '../lib/journey';
import { name, refereePath, respondChallenge, sendChallenge, sendLiveChallenge, useSocial, type Card, type Social } from '../lib/battles';
import { color, font, radius, space, touch, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';
import { TextLink } from '../components/TextLink';

const EXERCISES = matchExercises();

export default function Battle() {
  const { session } = useAuth();
  const me = session?.user.id;
  const { data, error, reload } = useSocial(me);
  const [friend, setFriend] = useState<string | null>(null);
  const [exercise, setExercise] = useState('pushup');
  const [seconds, setSeconds] = useState<number>(60);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Default to the first friend (online first) once the list arrives.
  useEffect(() => {
    if (data && !data.friends.some((f) => f.id === friend)) setFriend(data.friends[0]?.id ?? null);
  }, [data, friend]);

  if (!me) return null;
  const now = Date.now();
  const open = data?.battles.filter((b) => ['incoming', 'your_turn', 'lobby', 'live'].includes(battleState(b, me, now))) ?? [];
  const recent = data?.battles.filter((b) => !open.includes(b)).slice(0, 10) ?? [];
  const picked = data?.friends.find((f) => f.id === friend);

  const send = async () => {
    if (!picked || busy) return;
    setBusy(true);
    setSendError(null);
    try {
      const id = await (live ? sendLiveChallenge : sendChallenge)(picked.id, exercise, seconds);
      // Async: you play your set first. Live: you wait in the lobby for your friend.
      router.push(refereePath({ id, exercise_id: exercise, duration_s: seconds, mode: live ? 'live' : 'async' }));
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Heading text="1v1 Battle" highlight="Battle" />
      {error && <ErrorNote what="load battles" error={error} onRetry={reload} />}
      {!data && !error && <ActivityIndicator color={color.accent} accessibilityLabel="Loading battles" />}

      {open.map((b) => <Invite key={b.id} b={b} data={data!} onChange={reload} />)}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={type.label}>Friends</Text>
        <TextLink label="Add friends" style={{ color: color.blue }} onPress={() => router.push('/friends')} />
      </View>
      {data && data.friends.length === 0 ? (
        <GlassCard style={{ gap: space.sm }}>
          <Text style={type.body}>Battles are with friends. Add one by username or send them your invite link.</Text>
          <Button label="Add friends" variant="secondary" onPress={() => router.push('/friends')} />
        </GlassCard>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md }}>
          {data?.friends.map((f) => <FriendDot key={f.id} card={f} selected={f.id === friend} onPress={() => setFriend(f.id)} />)}
        </ScrollView>
      )}

      <Text style={type.label}>Exercise</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {EXERCISES.map((e) => <Chip key={e.id} label={isBetaMatchExercise(e.id) ? `${e.name} · Beta` : e.name} selected={e.id === exercise} onPress={() => setExercise(e.id)} />)}
      </View>
      <Text style={type.label}>Time</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {BATTLE_SECONDS.map((s) => <Chip key={s} label={`${s} s`} selected={s === seconds} onPress={() => setSeconds(s)} />)}
      </View>

      <Text style={type.label}>Mode</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Chip label="Take turns" selected={!live} onPress={() => setLive(false)} />
        <Chip label="Live, together now" selected={live} onPress={() => setLive(true)} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Side label="You" who="Your rank" card={data?.cards[me]} tier={tierOf(data, me, exercise)} ring="accent" />
        <Text style={[type.h3, { color: color.muted }]} accessibilityLabel="versus">VS</Text>
        <Side label={picked ? name(picked) : 'Pick a friend'} who="Their rank" card={picked} tier={picked ? tierOf(data, picked.id, exercise) : '—'} ring="blue" />
      </View>

      <GlassCard style={{ gap: space.xs }}>
        <Text style={type.small}>{MATCH_CAMERA_COPY} {MATCH_UPLOAD_COPY}</Text>
        {isBetaMatchExercise(exercise) && <Text style={type.small}>Pull-up matches are in Beta: the camera count is less sure, so set the phone up carefully.</Text>}
        <Text style={type.label}>Rules</Text>
        {BATTLE_RULES.map((r) => (
          <View key={r} style={{ flexDirection: 'row', gap: space.sm }}>
            <Ionicons name="checkmark" size={14} color={color.mint} style={{ marginTop: 2 }} />
            <Text style={[type.small, { flex: 1 }]}>{r}</Text>
          </View>
        ))}
      </GlassCard>

      {sendError && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{sendError}</Text>}
      <Button label={busy ? 'Sending…' : picked ? `Send challenge to ${name(picked)}` : 'Send challenge'}
        onPress={picked && !busy ? send : undefined} icon={<Ionicons name="flash" size={18} color={color.onAccent} />} />
      <Text style={type.small}>{live
        ? `${picked ? name(picked) : 'Your friend'} has 10 minutes to join. You both pass the camera check, press Ready, and start on the same 3-2-1.`
        : `You do your set first, then ${picked ? name(picked) : 'your friend'} gets the challenge.`}</Text>

      {recent.length > 0 && <Text style={type.label}>Recent battles</Text>}
      {recent.map((b) => <Row key={b.id} b={b} data={data!} />)}
    </Screen>
  );
}

const tierOf = (d: Social | null, id: string, ex: string) => (d ? rankFromXp(d.xp[id]?.[ex] ?? 0).label : '—');

function FriendDot({ card, selected, onPress }: { card: Card; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}
      accessibilityLabel={`${name(card)}, ${card.online ? 'online' : 'offline'}`}
      style={{ alignItems: 'center', gap: 4, minWidth: touch, opacity: selected ? 1 : 0.75 }}>
      <View>
        <Avatar name={name(card)} size={48} ring={selected ? 'accent' : 'blue'} />
        <View style={{ position: 'absolute', right: 0, bottom: 0, width: 14, height: 14, borderRadius: 7, borderWidth: 2,
          borderColor: color.bg, backgroundColor: card.online ? color.mint : '#3A4466' }} />
      </View>
      <Text style={[type.small, selected && { color: color.text, fontFamily: font.bodyBold }]} numberOfLines={1}>{name(card)}</Text>
    </Pressable>
  );
}

function Side({ label, who, card, tier, ring }: { label: string; who: string; card?: Card; tier: string; ring: 'accent' | 'blue' }) {
  return (
    <GlassCard style={{ flex: 1, alignItems: 'center', gap: space.xs, borderColor: ring === 'blue' ? 'rgba(77,124,255,0.35)' : 'rgba(255,196,0,0.35)' }}
      accessible accessibilityLabel={`${label}, ${who} ${tier}`}>
      <Avatar name={card ? name(card) : label} size={52} ring={ring} />
      <Text style={type.h3} numberOfLines={1}>{label}</Text>
      <Text style={[type.small, { color: ring === 'blue' ? color.blue : color.accent, fontVariant: ['tabular-nums'] }]}>{tier}</Text>
    </GlassCard>
  );
}

/** Notification: a friend played and is waiting for you, or it's your turn to play. */
function Invite({ b, data, onChange }: { b: BattleRow; data: Social; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const friend = name(data.cards[opponentOf(b, data.me)]);
  const state = battleState(b, data.me, Date.now());
  const act = async (accept: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      if (state === 'incoming') await respondChallenge(b.id, accept);
      if (accept) router.push(refereePath(b));
      else onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      onChange();
    } finally {
      setBusy(false);
    }
  };
  return (
    <GlassCard style={{ gap: space.md, borderColor: 'rgba(77,124,255,0.35)' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Avatar name={friend} ring="blue" />
        <View style={{ flex: 1 }}>
          <Text style={type.h3}>{state === 'incoming' ? `${friend} challenged you${b.mode === 'live' ? ' live' : ''}` : state === 'your_turn' ? `Your turn vs ${friend}` : `Live vs ${friend}`}</Text>
          <Text style={type.small}>{exerciseName(b.exercise_id)} · {b.duration_s} s · {timeLeft(b, Date.now())}</Text>
        </View>
      </View>
      {err && <Text style={[type.small, { color: color.red }]}>{err}</Text>}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {state === 'incoming' && <Button style={{ flex: 1 }} variant="secondary" label="Decline" onPress={busy ? undefined : () => act(false)} />}
        <Button style={{ flex: 1, borderRadius: radius.md }} label={busy ? '…' : state === 'incoming' ? (b.mode === 'live' ? 'Join live' : 'Accept & play') : state === 'your_turn' ? 'Play now' : 'Open'}
          onPress={busy ? undefined : () => act(true)} />
      </View>
    </GlassCard>
  );
}

function Row({ b, data }: { b: BattleRow; data: Social }) {
  const friend = name(data.cards[opponentOf(b, data.me)]);
  const s = battleState(b, data.me, Date.now());
  const tone = s === 'won' ? color.mint : s === 'lost' ? color.red : s === 'review' ? color.accent : color.muted;
  return (
    <Pressable onPress={() => router.push(`/battle-result/${b.id}`)} accessibilityRole="button"
      accessibilityLabel={`${exerciseName(b.exercise_id)} with ${friend}: ${stateText(s, friend)}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch + 8 }}>
      <Avatar name={friend} size={32} ring="blue" />
      <View style={{ flex: 1 }}>
        <Text style={type.body}>{exerciseName(b.exercise_id)} · {b.duration_s} s vs {friend}</Text>
        <Text style={[type.small, { color: tone }]}>{stateText(s, friend)}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={color.muted} />
    </Pressable>
  );
}
