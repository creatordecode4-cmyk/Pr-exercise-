// Arena: pick a match exercise, press "Start 1v1 Battle", wait for an opponent, play with the camera referee.
// Today the opponent is always a practice BOT on this phone (lib/arena findOpponent): no rank, no XP, nothing uploaded.
// Challenges friends already sent you (real ranked battles) still show here so they can be answered; the friends
// screen and the real-battle code stay as they were.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BOT_DIFFICULTIES, BOT_DIFFICULTY_LABEL, BOT_MATCH_SECONDS, DEFAULT_BOT_DIFFICULTY, battleState, isBetaMatchExercise, matchExercises, opponentOf, stateText, timeLeft, type BattleRow, type BotDifficulty, type MatchCameraExercise } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { Chip } from '../components/Chip';
import { useAuth } from '../lib/auth';
import { exerciseName } from '../lib/journey';
import { name, refereePath, respondChallenge, useSocial, type Social } from '../lib/battles';
import { findOpponent, prepareBotMatch, setBotMatch } from '../lib/arena';
import { color, radius, space, touch, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';

const EXERCISES = matchExercises();
/** One line under the picker: what the BOT aims for (your best, or the starter number on a first match). */
const DIFFICULTY_NOTE: Record<BotDifficulty, string> = {
  easy: 'Easy: the BOT aims for your best (first match: a starter number).',
  normal: 'Normal: your best (or a starter number) +1 or +2.',
  hard: 'Hard: your best (or a starter number) +3 to +5, about 15% more.',
  insane: 'Insane: your best (or a starter number) +6 to +9, about 30% more.',
};

export default function Battle() {
  const { session } = useAuth();
  const me = session?.user.id;
  const { data, error, reload } = useSocial(me);
  const [exercise, setExercise] = useState<MatchCameraExercise>(EXERCISES[0].id as MatchCameraExercise);
  const [difficulty, setDifficulty] = useState<BotDifficulty>(DEFAULT_BOT_DIFFICULTY);
  const [finding, setFinding] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const searchId = useRef(0); // a newer search (or Cancel / leaving the screen) makes an older one stale
  useEffect(() => () => { searchId.current++; }, []);

  if (!me) return null;
  const now = Date.now();
  const open = data?.battles.filter((b) => ['incoming', 'your_turn', 'lobby', 'live'].includes(battleState(b, me, now))) ?? [];
  const recent = data?.battles.filter((b) => !open.includes(b)).slice(0, 10) ?? [];

  const start = async () => {
    if (finding) return;
    const id = ++searchId.current;
    setFinding(true);
    setStartError(null);
    try {
      const [opponent, match] = await Promise.all([findOpponent(), prepareBotMatch(exercise, difficulty)]);
      if (id !== searchId.current) return;
      if (opponent.kind === 'bot') {
        setBotMatch(match);
        router.push(`/referee/${match.exerciseId}?bot=1`);
      }
    } catch (e) {
      if (id === searchId.current) setStartError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === searchId.current) setFinding(false);
    }
  };
  const cancel = () => {
    searchId.current++;
    setFinding(false);
  };

  return (
    <Screen>
      <Heading tab="battle" text="1v1 Battle" highlight="Battle" />

      <Text style={type.label}>Exercise</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {EXERCISES.map((e) => <Chip key={e.id} label={isBetaMatchExercise(e.id) ? `${e.name} · Beta` : e.name} selected={e.id === exercise}
          onPress={finding ? undefined : () => setExercise(e.id as MatchCameraExercise)} />)}
      </View>

      <Text style={type.label}>BOT difficulty</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel="BOT difficulty">
        {BOT_DIFFICULTIES.map((d) => <Chip key={d} label={BOT_DIFFICULTY_LABEL[d]} selected={d === difficulty}
          onPress={finding ? undefined : () => setDifficulty(d)} />)}
      </View>
      <Text style={type.small}>{DIFFICULTY_NOTE[difficulty]}</Text>

      {finding ? (
        <GlassCard style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xl }}>
          <ActivityIndicator color={color.battle} />
          <Text style={type.h3} accessibilityLiveRegion="polite">Finding opponent...</Text>
          <Text style={type.small}>{exerciseName(exercise)} · {BOT_MATCH_SECONDS} s · {BOT_DIFFICULTY_LABEL[difficulty]}</Text>
          <Button label="Cancel" variant="secondary" onPress={cancel} />
        </GlassCard>
      ) : (
        <Pressable onPress={start} accessibilityRole="button" accessibilityLabel={`Start 1v1 Battle, ${exerciseName(exercise)}, ${BOT_MATCH_SECONDS} seconds`}
          style={({ pressed }) => ({ minHeight: touch * 2, borderRadius: radius.lg, backgroundColor: color.battleFill, alignItems: 'center',
            justifyContent: 'center', flexDirection: 'row', gap: space.sm, opacity: pressed ? 0.85 : 1 })}>
          <Ionicons name="flash" size={26} color={color.onBattle} />
          <Text style={[type.h2, { color: color.onBattle }]}>Start 1v1 Battle</Text>
        </Pressable>
      )}
      {startError && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{startError}</Text>}

      <GlassCard style={{ gap: space.xs }}>
        {/* One line, not two that both said "on your phone, nothing uploaded". */}
        <Text style={type.small}>Practice match vs a BOT: no rank or XP. Your camera counts reps on your phone; nothing is uploaded. {BOT_MATCH_SECONDS} s, most valid reps wins (plank: the longest good hold).</Text>
        {isBetaMatchExercise(exercise) && <Text style={type.small}>Pull-ups are in Beta: the camera count is less sure, so set the phone up carefully.</Text>}
      </GlassCard>

      {error && <ErrorNote what="load battles" error={error} onRetry={reload} />}
      {!data && !error && <ActivityIndicator color={color.battle} accessibilityLabel="Loading battles" />}
      {open.length > 0 && <Text style={type.label}>Challenges waiting for you</Text>}
      {open.map((b) => <Invite key={b.id} b={b} data={data!} onChange={reload} />)}

      {recent.length > 0 && <Text style={type.label}>Recent battles</Text>}
      {recent.map((b) => <Row key={b.id} b={b} data={data!} />)}
    </Screen>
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
    <GlassCard tone="blue" style={{ gap: space.md }}>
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
  const tone = s === 'won' ? color.mint : s === 'lost' ? color.red : s === 'review' ? color.battle : color.muted;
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
