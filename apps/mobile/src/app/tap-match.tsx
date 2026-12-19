// Practice vs BOT without the camera: offered only on the camera error screen of a BOT practice match
// (canPlayWithoutCamera). The player taps once per rep (taps closer than MIN_REP_MS are ignored), or starts
// and stops a timer for the plank. Nothing goes to the server: no session, no upload, no XP, no rank, and
// the taps are not saved as "recent sets" (they would set the next bot from unchecked numbers).
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  NO_HOLD, NO_TAPS, TAP_PRACTICE_LABEL, botScoreAt, formatSeconds, heldSeconds, startHold, stopHold, tapRep,
  type TapHold, type TapReps,
} from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { BotLobby, BotName } from '../components/BotPanels';
import { getBotMatch, setBotMatch, setBotResult } from '../lib/arena';
import { exerciseName } from '../lib/journey';
import { color, font, radius, space, type } from '../theme';

export default function TapMatch() {
  const m = getBotMatch();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [reps, setReps] = useState<TapReps>(NO_TAPS);
  const [hold, setHold] = useState<TapHold>(NO_HOLD);
  const done = useRef(false);

  const endMs = (m?.seconds ?? 0) * 1000;
  const elapsed = startedAt === null ? 0 : Math.min(now - startedAt, endMs);
  const plank = m?.exerciseId === 'plank';
  const you = plank ? heldSeconds(hold, elapsed, endMs) : reps.count;

  useEffect(() => {
    if (startedAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [startedAt]);

  useEffect(() => {
    if (!m || startedAt === null || elapsed < endMs || done.current) return;
    done.current = true;
    // Like the camera bot match: the bot's final score is its whole fixed schedule.
    setBotResult({ match: m, you, bot: m.schedule.length, tap: true });
    setBotMatch(null);
    router.replace('/arena-result');
  }, [elapsed, endMs, m, startedAt, you]);

  if (!m) {
    return (
      <Screen nav={false}>
        <Heading text="Practice match" highlight="Practice" />
        <Text style={type.body}>No practice match to play. Start one from the Arena.</Text>
        <Button label="Back to the Arena" onPress={() => router.replace('/battle')} />
      </Screen>
    );
  }

  const t = () => Date.now() - (startedAt ?? Date.now());
  const bot = botScoreAt(m.schedule, elapsed);
  const show = (n: number) => (plank ? formatSeconds(n) : String(n));
  const left = Math.ceil((endMs - elapsed) / 1000);

  return (
    <Screen nav={false}>
      <Heading text="Play without camera" highlight="without camera" />
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }} accessible accessibilityLabel={TAP_PRACTICE_LABEL}>
        <Ionicons name="hand-left-outline" size={16} color={color.battle} />
        <Text style={[type.body, { flex: 1, color: color.battle, fontFamily: font.bodyBold }]}>{TAP_PRACTICE_LABEL}</Text>
      </View>
      <Text style={type.small}>
        {exerciseName(m.exerciseId)} · {m.seconds} s. {plank
          ? 'Start the timer when you are in the plank, stop it when you drop.'
          : 'Tap the big button once for each rep you do. Taps less than 0.8 s apart are not counted.'}
        {' '}Nobody checks this count, so it is just for practice.
      </Text>

      {startedAt === null ? (
        <GlassCard style={{ gap: space.md }}>
          <BotLobby m={m} />
          <Button label="Start the clock" onPress={() => { const n = Date.now(); setNow(n); setStartedAt(n); }} />
        </GlassCard>
      ) : (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[type.h3, { fontVariant: ['tabular-nums'] }]} accessibilityLabel={`${left} seconds left`}>{formatSeconds(left)} left</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessible accessibilityLabel={`${m.name}, BOT: ${show(bot)}`}>
              <BotName name={m.name} />
              <Text style={[type.body, { color: color.blue, fontFamily: font.bodyBold }]}>{show(bot)}</Text>
            </View>
          </View>
          {plank ? (
            <BigButton
              label={hold.since === null ? 'Start plank timer' : 'Stop plank timer'}
              sub={`You: ${show(you)} held`}
              active={hold.since !== null}
              onPress={() => setHold((h) => (h.since === null ? startHold(h, t(), endMs) : stopHold(h, t(), endMs)))}
            />
          ) : (
            <BigButton label="Tap for each rep" sub={`You: ${you} reps`} onPress={() => setReps((r) => tapRep(r, t(), endMs))} />
          )}
        </>
      )}
      <Button label="Leave match" variant="secondary" onPress={() => { setBotMatch(null); router.replace('/battle'); }} />
    </Screen>
  );
}

function BigButton({ label, sub, onPress, active }: { label: string; sub: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}. ${sub}`}
      style={({ pressed }) => ({
        minHeight: 240, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center', gap: space.sm,
        backgroundColor: active ? color.mintFill : color.battleFill, opacity: pressed ? 0.8 : 1,
      })}>
      <Text style={{ fontFamily: font.headingBlack, fontSize: 64, color: color.onBattle, fontVariant: ['tabular-nums'] }}>{sub.replace(/^You: /, '').split(' ')[0]}</Text>
      <Text style={{ fontFamily: font.bodyBold, fontSize: 18, color: color.onBattle }}>{label}</Text>
      <Text style={{ fontFamily: font.body, fontSize: 14, color: color.onBattle }}>{sub}</Text>
    </Pressable>
  );
}
