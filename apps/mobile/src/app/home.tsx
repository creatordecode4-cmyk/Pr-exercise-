import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useIsFocused } from 'expo-router';
import {
  battleState, dayDone, GOAL_LABELS, nextWorkoutLine, opponentOf, overallRank, PLAN_LEVEL_NAME, progressText, rankFromXp, roundKcal, targetLine, timeLeft,
  TRAINING_DAYS_A_WEEK, WEEKDAY_NAMES, type Rank,
} from '@pr/core';
import { Screen } from '../components/Screen';
import { GlassCard } from '../components/GlassCard';
import { ProgressBar } from '../components/ProgressBar';
import { PressScale } from '../components/PressScale';
import { Ring } from '../components/Ring';
import { Button } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { RankEmblem } from '../components/RankEmblem';
import { useAuth } from '../lib/auth';
import { exerciseName, useJourney } from '../lib/journey';
import { useTodayPlan } from '../lib/practice';
import { useFoodLog } from '../lib/food';
import { askNow, useCheckIn } from '../lib/checkin';
import { name as cardName, useSocial } from '../lib/battles';
import { supabase } from '../lib/supabase';
import { color, font, radius, space, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';
import { TodayList } from '../components/TodayList';

const n = (x: number) => x.toLocaleString('en-US');

export default function Home() {
  const { session, profile } = useAuth();
  const name = profile?.display_name || 'there';
  const [rank, setRank] = useState<Rank | null>(null);
  const [rankError, setRankError] = useState<string | null>(null);
  const plan = useTodayPlan();
  // Loading it also rolls the server's weekly plan over (Food and Edit my details use it).
  const { data: journey } = useJourney(profile);
  const food = useFoodLog(session?.user.id);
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

  const today = plan?.day && !plan.done ? dayDone(plan.day, plan.results) : null;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Text style={type.title} numberOfLines={1} accessibilityRole="header">Hey {name}</Text>
          <Text style={[type.body, { color: color.muted }]}>{plan && !plan.day ? 'Rest well today.' : plan?.done ? 'Good work today.' : 'Ready to train today?'}</Text>
        </View>
        <PressScale onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Profile and settings">
          <Avatar name={name} size={56} />
        </PressScale>
      </View>

      {/* Today's session, exactly as the Workout Plan has it: targets reached out of today's exercises. */}
      <GlassCard style={{ gap: space.md }}>
        {plan?.day && today ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
            <Ring value={today.done} max={today.total} label={`Today's goal: ${today.done} of ${today.total} exercises done`}>
              <Text style={[type.body, { fontFamily: font.bodyBold, fontSize: 24, lineHeight: 30 }]}>{Math.round((today.done / today.total) * 100)}%</Text>
            </Ring>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.small}>Today’s goal</Text>
              <Text style={[type.body, { fontFamily: font.bodyBold, fontSize: 18, lineHeight: 24 }]}>{today.done} / {today.total} exercises</Text>
              <Text style={type.small}>{plan.day.title} · {WEEKDAY_NAMES[plan.day.day - 1]}</Text>
            </View>
          </View>
        ) : plan ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
            <Ionicons name={plan.done ? 'checkmark-circle' : 'moon'} size={48} color={color.accent} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.title} accessibilityRole="header">{plan.done ? 'Done for today' : 'Rest day'}</Text>
              <Text style={type.body}>{nextWorkoutLine(plan.next, plan.state.level)}</Text>
              {!plan.done && <Text style={type.small}>Rest days don’t break your streak.</Text>}
            </View>
          </View>
        ) : <Text style={type.small}>Loading your plan…</Text>}
        {mine && <Text style={type.small}>Goal: {GOAL_LABELS[mine.goal]}{target ? ` · ${target}` : ''}</Text>}
      </GlassCard>

      {/* No made-up numbers while something loads or fails: a dash, and the rank card below says why. */}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Stat icon="flame" tint={color.battle} value={plan ? `${plan.streak}` : '–'} label="Day streak" />
        <Stat icon="flash" tint={color.accent} value={rank ? rank.label : '–'} label={rank ? `${n(rank.xp)} XP` : 'Rank'} />
        <Stat icon="calendar" tint={color.blue} value={plan ? `${plan.trained} / ${TRAINING_DAYS_A_WEEK}` : '–'} label="This week" unit="training days" />
      </View>

      {/* The one main action: today's plan (no camera). Nothing to start on a rest day or once it is done. */}
      {today && (
        <Button big label="Start Workout" onPress={() => router.push('/train')}
          icon={<Ionicons name="play" size={22} color={color.onAccent} />} />
      )}

      <FoodCard kcal={food.data?.totals.kcal ?? null} protein={food.data?.totals.protein_g ?? null} target={journey?.targets?.kcal ?? null} error={food.error} />

      {invite && social && (
        <GlassCard tone="blue" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Avatar name={cardName(social.cards[opponentOf(invite, social.me)])} ring="blue" />
          <View style={{ flex: 1 }}>
            <Text style={type.h3}>
              {battleState(invite, social.me, now) === 'incoming'
                ? `${cardName(social.cards[opponentOf(invite, social.me)])} challenged you` : 'Your battle turn'}
            </Text>
            <Text style={type.small}>{exerciseName(invite.exercise_id)} · {invite.duration_s}s · {timeLeft(invite, now)}</Text>
          </View>
          <Button label="Open" onPress={() => router.push('/battle')} />
        </GlassCard>
      )}

      <View style={{ gap: space.md }}>
        <Text style={[type.body, { fontFamily: font.bodyBold, fontSize: 18 }]} accessibilityRole="header">Quick Access</Text>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Quick icon="barbell" tint={color.accent} title="Workout Plan" note={plan ? PLAN_LEVEL_NAME[plan.state.level] : 'Your level plan'} onPress={() => router.push('/train')} />
          <Quick icon="flash" tint={color.battle} title="Battle Mode" note="vs BOT · no XP" onPress={() => router.push('/battle')} />
        </View>
      </View>

      <RankCard rank={rank} error={rankError} />

      {plan?.day && !plan.done && (
        <GlassCard style={{ gap: space.sm }}>
          <Text style={[type.body, { fontFamily: font.bodyBold, fontSize: 18 }]} accessibilityRole="header">Today’s exercises</Text>
          <TodayList day={plan.day} results={plan.results} />
          <Text style={type.small}>{PLAN_LEVEL_NAME[plan.state.level]} · {progressText(plan.state)}</Text>
        </GlassCard>
      )}
    </Screen>
  );
}

type Icon = keyof typeof Ionicons.glyphMap;

function Stat({ icon, tint, value, label, unit }: { icon: Icon; tint: string; value: string; label: string; /** Extra words for the screen reader. */ unit?: string }) {
  return (
    <GlassCard accessible accessibilityLabel={`${label}: ${value}${unit ? ` ${unit}` : ''}`} style={{ flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: space.xs, paddingVertical: space.md }}>
      <Ionicons name={icon} size={24} color={tint} />
      <Text numberOfLines={1} adjustsFontSizeToFit style={[type.body, { fontFamily: font.bodyBold, fontSize: 17, lineHeight: 24 }]}>{value}</Text>
      <Text numberOfLines={1} style={[type.small, { fontSize: 12 }]}>{label}</Text>
    </GlassCard>
  );
}

function Quick({ icon, tint, title, note, onPress }: { icon: Icon; tint: string; title: string; note: string; onPress: () => void }) {
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={`${title}, ${note}`} onPress={onPress} style={{ flex: 1 }}>
      <GlassCard style={{ alignItems: 'center', gap: space.xs, borderRadius: radius.lg }}>
        <Ionicons name={icon} size={28} color={tint} />
        <Text style={[type.body, { fontFamily: font.bodyBold }]}>{title}</Text>
        <Text style={[type.small, { textAlign: 'center' }]}>{note}</Text>
      </GlassCard>
    </PressScale>
  );
}

/** Food eaten today, from the meals really logged. Opens Food; the button goes straight to adding. */
function FoodCard({ kcal, protein, target, error }: { kcal: number | null; protein: number | null; target: number | null; error: string | null }) {
  const eaten = kcal === null ? null : `~${n(roundKcal(kcal))}${target ? ` of ${n(target)}` : ''} kcal`;
  return (
    <GlassCard style={{ gap: space.md }}>
      <PressScale accessibilityRole="button" accessibilityLabel={`Food today: ${eaten ?? (error ? 'could not load' : 'loading')}. Open food`} onPress={() => router.replace('/food')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 }}>
          <Ionicons name="restaurant" size={26} color={color.accent} />
          <View style={{ flex: 1 }}>
            <Text style={type.small}>Food today (estimate)</Text>
            <Text style={[type.body, { fontFamily: font.bodyBold, fontSize: 18, lineHeight: 24 }]}>{eaten ?? (error ? 'Could not load' : 'Loading…')}</Text>
            {protein !== null && <Text style={type.small}>Protein ~{Math.round(protein)} g</Text>}
          </View>
          <Ionicons name="chevron-forward" size={22} color={color.muted} />
        </View>
      </PressScale>
      <Button variant="secondary" label="Add food" onPress={() => router.push('/food-scan?source=manual')} icon={<Ionicons name="add" size={18} color={color.text} />} />
    </GlassCard>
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
