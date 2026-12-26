import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useIsFocused } from 'expo-router';
import { battleState, isPlanLevel, GOAL_LABELS, macroTargets, opponentOf, overallRank, PLAN_LEVEL_NAME, progressText, rankFromXp, targetLine, timeLeft, type Rank } from '@pr/core';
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
import { exerciseName, useJourney } from '../lib/journey';
import { useTodayPlan } from '../lib/practice';
import { askNow, useCheckIn } from '../lib/checkin';
import { name as cardName, useSocial } from '../lib/battles';
import { useFoodToday } from '../lib/food';
import { supabase } from '../lib/supabase';
import { color, radius, space, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';
import { TodayList } from '../components/TodayList';

const n = (x: number) => x.toLocaleString('en-US');

export default function Home() {
  const { session, profile } = useAuth();
  const name = profile?.display_name || 'there';
  const [rank, setRank] = useState<Rank | null>(null);
  const [rankError, setRankError] = useState<string | null>(null);
  const { data: food } = useFoodToday(session?.user.id);
  const plan = useTodayPlan(isPlanLevel(profile?.level) ? profile.level : undefined);
  // Journey (its screen is no longer linked) still gives the calorie targets.
  const { data: j, error: jError, reload: jReload } = useJourney(profile);
  const { data: social } = useSocial(session?.user.id);
  // Existing users answer four short questions once (saved on this phone). Asked here, never over a battle or a set.
  const checkIn = useCheckIn(profile);
  const isFocused = useIsFocused();
  useEffect(() => {
    if (isFocused && profile?.onboarded_at && checkIn === null && askNow(profile.id)) router.replace('/checkin');
  }, [isFocused, profile, checkIn]);
  const mine = checkIn?.answers;
  const target = mine ? targetLine(mine, profile?.weight_kg) : null;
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
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        <View style={{ flex: 1, gap: space.xs }}>
          <View style={{ flexDirection: 'row', minHeight: 32 }}>
            {/* Train's practice streak, saved on this phone. No placeholder while it loads. */}
            {plan && <Chip label={`${plan.streak}-day streak`} icon={<Ionicons name="flame-outline" size={14} color={color.red} />} />}
          </View>
          <Heading tab="home" oneLine text={`Hey ${name}`} highlight={name} />
        </View>
        <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings"
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Avatar name={name} />
        </Pressable>
      </View>

      {/* The one main action: today's plan in Train (no camera). */}
      <Button big label="Start workout" onPress={() => router.push('/train')}
        icon={<Ionicons name="barbell" size={24} color={color.onAccent} />} />

      <RankCard rank={rank} error={rankError} />

      {/* The same session as Train, from the level plan. */}
      <GlassCard style={{ gap: space.md }}>
        <View style={{ gap: 2 }}>
          <Text style={type.label}>{plan ? `Next up today · Day ${plan.state.nextDay} of 3` : 'Loading your plan…'}</Text>
          {plan && <Text style={type.h2} accessibilityRole="header">{plan.day.title}</Text>}
        </View>
        {plan && <TodayList day={plan.day} results={plan.results} />}
        {plan && <Text style={type.small}>{PLAN_LEVEL_NAME[plan.state.level]} · {progressText(plan.state)}</Text>}
        {plan && mine && <Text style={type.small}>This week: {plan.trained} of {mine.days} training days</Text>}
        {mine && <Text style={type.small}>Goal: {GOAL_LABELS[mine.goal]}{target ? ` · ${target}` : ''}</Text>}
      </GlassCard>

      {invite && social ? (
        <GlassCard tone="blue" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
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
        <Button variant="secondary" label="1v1 Battle in the Arena" onPress={() => router.push('/battle')}
          icon={<Ionicons name="flash-outline" size={18} color={color.text} />} />
      )}

      {!j && jError && <ErrorNote what="load your calorie targets" error={jError} onRetry={jReload} />}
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
