import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { STAGES, battleState, macroTargets, mock, opponentOf, overallRank, rankFromXp, timeLeft, type Rank } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { ProgressBar } from '../components/ProgressBar';
import { FuelCard } from '../components/FuelCard';
import { Button } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { Chip } from '../components/Chip';
import { RankEmblem } from '../components/RankEmblem';
import { useAuth } from '../lib/auth';
import { exerciseName, taskText, useJourney } from '../lib/journey';
import { name as cardName, useSocial } from '../lib/battles';
import { useFoodToday } from '../lib/food';
import { supabase } from '../lib/supabase';
import { color, radius, space, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';
import { TextLink } from '../components/TextLink';

const n = (x: number) => x.toLocaleString('en-US');

export default function Home() {
  const { session, profile } = useAuth();
  const name = profile?.display_name || 'there';
  const [rank, setRank] = useState<Rank | null>(null);
  const [rankError, setRankError] = useState<string | null>(null);
  // STUB: last set stays mock until set history is built.
  const { data: food } = useFoodToday(session?.user.id);
  const { data: j, error: jError, reload: jReload } = useJourney(profile);
  const { data: social } = useSocial(session?.user.id);
  const now = Date.now();
  // Inbox: a friend's challenge waiting for you, else a battle where it's your turn.
  const invite = social?.battles.find((b) => battleState(b, social.me, now) === 'incoming')
    ?? social?.battles.find((b) => battleState(b, social.me, now) === 'your_turn');

  useEffect(() => {
    if (!supabase || !session) return;
    let live = true;
    supabase
      .from('ranks')
      .select('xp')
      .eq('user_id', session.user.id)
      .then(({ data, error }) => {
        if (!live) return;
        setRankError(error ? error.message : null);
        if (data) setRank(overallRank(data.map((r) => r.xp)));
      });
    return () => { live = false; };
  }, [session]);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={type.label}>{j ? `Active weeks · ${j.plan.active_weeks}` : ' '}</Text>
          <Heading text={`Hey ${name}`} highlight={name} />
        </View>
        <Chip label={j ? `${j.streak}-day streak` : '–'} icon={<Ionicons name="flame-outline" size={14} color={color.red} />} style={{ marginRight: space.sm }} />
        <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings"
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Avatar name={name} />
        </Pressable>
      </View>

      <RankCard rank={rank} error={rankError} />

      <GlassCard style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={type.label}>{!j ? (jError ? 'Your plan' : 'Loading your plan…') : j.pausedNow ? 'Paused' : j.todayPlan && !j.todayDone ? 'Next up today' : 'Next session'}</Text>
          {j && <TextLink label={`${STAGES[j.plan.stage]} · ${Math.round(j.stageProgress * 100)}%`} a11yLabel={`Your journey: ${STAGES[j.plan.stage]}, ${Math.round(j.stageProgress * 100)}% to the next stage`} onPress={() => router.push('/journey')} />}
        </View>
        {!j && jError && <ErrorNote what="load your plan" error={jError} onRetry={jReload} />}
        <Text style={[type.h2, { fontVariant: ['tabular-nums'] }]}>{j?.nextTask ? taskText(j.nextTask) : j ? 'All done this week' : ' '}</Text>
        {j?.nextTask && !j.pausedNow && (
          <Button label="Open AI referee" onPress={() => router.push(`/referee/${j.nextTask!.exerciseId}`)}
            icon={<Ionicons name="camera-outline" size={18} color={color.onAccent} />} />
        )}
        <Button variant="secondary" label="Your Journey" onPress={() => router.push('/journey')}
          icon={<Ionicons name="map-outline" size={18} color={color.text} />} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="checkmark" size={14} color={color.mint} />
          <Text style={type.small}>{mock.home.lastSet}</Text>
        </View>
      </GlassCard>

      {invite && social ? (
        <GlassCard style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, borderColor: 'rgba(77,124,255,0.35)' }}>
          <Avatar name={cardName(social.cards[opponentOf(invite, social.me)])} ring="blue" />
          <View style={{ flex: 1 }}>
            <Text style={type.h3}>
              {battleState(invite, social.me, now) === 'incoming'
                ? `${cardName(social.cards[opponentOf(invite, social.me)])} challenged you` : 'Your battle turn'}
            </Text>
            <Text style={type.small}>{exerciseName(invite.exercise_id)} · {invite.duration_s}s · {timeLeft(invite, now)}</Text>
          </View>
          <Button label="Open" style={{ borderRadius: radius.md }} onPress={() => router.push('/battle')} />
        </GlassCard>
      ) : (
        <Button variant="secondary" label="Challenge a friend" onPress={() => router.push('/battle')}
          icon={<Ionicons name="flash-outline" size={18} color={color.text} />} />
      )}

      <Pressable onPress={() => router.push('/food')} accessibilityRole="link" accessibilityLabel="Open Food">
        <FuelCard eaten={food?.totals ?? null} target={j?.targets ? macroTargets(j.targets.kcal, j.targets.proteinG) : null} />
      </Pressable>
    </Screen>
  );
}

function RankCard({ rank, error }: { rank: Rank | null; error: string | null }) {
  if (error) return <GlassCard><ErrorNote what="load your rank" error={error} /></GlassCard>;
  if (!rank) return <GlassCard><Text style={type.small}>Loading your rank…</Text></GlassCard>;
  return (
    <GlassCard style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={type.label}>Your rank</Text>
          <Text style={[type.number, { fontSize: 48, color: color.accent }]}>{rank.label}</Text>
        </View>
        <RankEmblem size={72} />
      </View>
      {rank.next === null ? (
        <Text style={type.small}>{n(rank.xp)} XP · top rank</Text>
      ) : (
        <>
          <ProgressBar value={rank.xp - rank.floor} max={rank.next - rank.floor} label={`${rank.label} XP progress`} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{n(rank.xp - rank.floor)} / {n(rank.next - rank.floor)} XP</Text>
            <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{n(rank.next - rank.xp)} to {rankFromXp(rank.next).label}</Text>
          </View>
        </>
      )}
    </GlassCard>
  );
}
