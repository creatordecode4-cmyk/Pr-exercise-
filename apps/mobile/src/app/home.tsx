import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { mock, overallRank, rankFromXp, type Rank } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { ProgressBar } from '../components/ProgressBar';
import { Button } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { Chip } from '../components/Chip';
import { RankEmblem } from '../components/RankEmblem';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { color, radius, space, type } from '../theme';

const n = (x: number) => x.toLocaleString('en-US');

export default function Home() {
  const { session, profile } = useAuth();
  const name = profile?.display_name || 'there';
  const [rank, setRank] = useState<Rank | null>(null);
  const [rankError, setRankError] = useState<string | null>(null);
  // STUB: day/streak, next workout, challenge and fuel stay mock until those features are built.
  const { next, challenge, fuel } = mock.home;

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
          <Text style={type.label}>Day {mock.home.day} of {mock.home.ofDays}</Text>
          <Heading text={`Hey ${name}`} highlight={name} />
        </View>
        <Chip label={String(mock.home.streak)} icon={<Ionicons name="flame-outline" size={14} color={color.red} />} style={{ marginRight: space.sm }} />
        <Avatar name={name} />
      </View>

      <RankCard rank={rank} error={rankError} />

      <GlassCard style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={type.label}>Next up · {next.done} of {next.total} today</Text>
          <Text style={type.small}>about {next.minutes} min</Text>
        </View>
        <Text style={[type.h2, { fontVariant: ['tabular-nums'] }]}>{next.name} · {next.sets}×{next.reps}</Text>
        <Button label="Open AI referee" onPress={() => router.push(`/referee/${next.exerciseId}`)}
          icon={<Ionicons name="camera-outline" size={18} color={color.onAccent} />} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="checkmark" size={14} color={color.mint} />
          <Text style={type.small}>{mock.home.lastSet}</Text>
        </View>
      </GlassCard>

      <GlassCard style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, borderColor: 'rgba(77,124,255,0.35)' }}>
        <Avatar name={challenge.from.name} ring="blue" />
        <View style={{ flex: 1 }}>
          <Text style={type.h3}>{challenge.from.name} challenged you</Text>
          <Text style={type.small}>{challenge.exercise} · {challenge.seconds}s · {challenge.tier}</Text>
        </View>
        {/* STUB: no-op until battles are built (later phase). */}
        <Button label="Accept" style={{ borderRadius: radius.md }} />
      </GlassCard>

      <GlassCard style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={type.h3}>Fuel today</Text>
          <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{n(fuel.kcal)} / {n(fuel.goal)} kcal</Text>
        </View>
        <ProgressBar value={fuel.kcal} max={fuel.goal} label="Calories eaten today" tone="mint" />
      </GlassCard>
    </Screen>
  );
}

function RankCard({ rank, error }: { rank: Rank | null; error: string | null }) {
  if (error) return <GlassCard><Text style={[type.body, { color: color.red }]}>Could not load your rank: {error}</Text></GlassCard>;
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
