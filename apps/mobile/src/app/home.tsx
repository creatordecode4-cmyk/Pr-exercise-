import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mock } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { ProgressBar } from '../components/ProgressBar';
import { Button } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { Chip } from '../components/Chip';
import { RankEmblem } from '../components/RankEmblem';
import { color, radius, space, type } from '../theme';

const n = (x: number) => x.toLocaleString('en-US');

export default function Home() {
  const { me } = mock;
  const { rank, next, challenge, fuel } = mock.home;
  const rankName = `${rank.tier} ${rank.division}`;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={type.label}>Day {mock.home.day} of {mock.home.ofDays}</Text>
          <Heading text={`Hey ${me.name}`} highlight={me.name} />
        </View>
        <Chip label={String(mock.home.streak)} icon={<Ionicons name="flame-outline" size={14} color={color.red} />} style={{ marginRight: space.sm }} />
        <Avatar name={me.name} />
      </View>

      <GlassCard style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={type.label}>Your rank</Text>
            <Text style={[type.number, { fontSize: 48, color: color.accent }]}>{rankName}</Text>
          </View>
          <RankEmblem size={72} />
        </View>
        <ProgressBar value={rank.xp} max={rank.nextXp} label={`${rankName} XP progress`} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{n(rank.xp)} / {n(rank.nextXp)} XP</Text>
          <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{n(rank.nextXp - rank.xp)} to go</Text>
        </View>
      </GlassCard>

      <GlassCard style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={type.label}>Next up · {next.done} of {next.total} today</Text>
          <Text style={type.small}>about {next.minutes} min</Text>
        </View>
        <Text style={[type.h2, { fontVariant: ['tabular-nums'] }]}>{next.name} · {next.sets}×{next.reps}</Text>
        {/* STUB: no-op until the AI referee screen is built (later phase). */}
        <Button label="Open AI referee" icon={<Ionicons name="camera-outline" size={18} color={color.onAccent} />} />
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
