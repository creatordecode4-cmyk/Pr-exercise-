import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  DAYS_PER_WEEK, NOT_MEDICAL_ADVICE, PACES, STAGES, addDays, weekStart, type Pace, type PlannedDay,
} from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { ProgressBar } from '../components/ProgressBar';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { useAuth } from '../lib/auth';
import { setPace, setPaused, taskText, useJourney } from '../lib/journey';
import { color, font, radius, space, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function JourneyScreen() {
  const { profile } = useAuth();
  const { data: j, error, reload } = useJourney(profile);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setActionError(null);
    try { await fn(); reload(); } catch (e) { setActionError(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  if (error) return <Screen><ErrorNote what="load your journey" error={error} onRetry={reload} /></Screen>;
  if (!j || !profile) return <Screen><Text style={type.small}>Loading your journey…</Text></Screen>;

  const stage = j.plan.stage;

  return (
    <Screen>
      <View style={{ gap: space.xs }}>
        <Text style={type.label}>Active weeks · {j.plan.active_weeks}</Text>
        <Heading text="Your Journey" highlight="Journey" />
        <Text style={type.small}>No deadline. Each stage unlocks when you hit its milestones.</Text>
      </View>

      <StagePath stage={stage} />

      <GlassCard style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Text style={type.h3}>Stage {stage + 1} · {STAGES[stage]}</Text>
          <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{Math.round(j.stageProgress * 100)}%</Text>
        </View>
        <ProgressBar value={j.stageProgress} max={1} label={`${STAGES[stage]} stage progress`} />
        {j.milestones.map((m) => (
          <View key={m.label} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }} accessible
            accessibilityLabel={`${m.label}: ${m.value} of ${m.target}${m.met ? ', done' : ''}`}>
            <Ionicons name={m.met ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={m.met ? color.mint : color.muted} />
            <Text style={[type.small, { flex: 1, color: color.text }]}>{m.label}</Text>
            <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{Math.min(m.value, 9999)} / {m.target}</Text>
          </View>
        ))}
      </GlassCard>

      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Stat label="Weight" value={profile.weight_kg ? `${profile.weight_kg} kg` : '—'} />
        <Stat label="Streak" value={`${j.streak} ${j.streak === 1 ? 'day' : 'days'}`} />
        <Stat label="Form" value={j.formPct === null ? '—' : `${j.formPct}%`} />
      </View>

      <GlassCard style={{ gap: space.md }}>
        <Text style={type.label}>This week</Text>
        <WeekStrip week={j.week} today={j.today} />
        {j.pausedNow ? (
          <Text style={type.body}>Paused. Your streak is safe; nothing is planned until you resume.</Text>
        ) : j.todayPlan ? (
          <View style={{ gap: space.xs }}>
            <Text style={type.h3}>{j.todayPlan.kind === 'test' ? (j.plan.baseline_done ? 'PR test today' : 'Baseline test today') : 'Today'}</Text>
            {j.todayPlan.kind === 'test' && <Text style={type.small}>One max-effort set of each. Your next weeks are set from these.</Text>}
            {j.todayPlan.tasks.map((t) => <Text key={t.exerciseId} style={type.body}>{taskText(t)}</Text>)}
            {j.todayDone && <Text style={[type.small, { color: color.mint }]}>Done for today. Nice.</Text>}
          </View>
        ) : (
          <Text style={type.body}>Rest day. {j.nextDay ? `Next: ${WEEKDAYS[(new Date(j.nextDay.date + 'T00:00:00Z').getUTCDay() + 6) % 7]}.` : 'See you next week.'}</Text>
        )}
        <Button
          label={j.pausedNow ? 'Resume to train' : 'Open Train'}
          onPress={() => j.pausedNow ? act(() => setPaused(j.plan, false)) : router.push('/train')}
          icon={<Ionicons name="barbell-outline" size={18} color={color.onAccent} />}
        />
        {/* Honest: this progress is built from sets on the server (workout_sessions); Train saves on this phone only. */}
        <Text style={type.small}>Your days, streak and stages here count only camera sets from battles with friends. Train sessions and BOT matches are saved on this phone and do not move them yet.</Text>
      </GlassCard>

      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.label}>Your pace</Text>
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          {PACES.map((p: Pace) => (
            <Chip key={p} label={`${p[0].toUpperCase()}${p.slice(1)} · ${DAYS_PER_WEEK[p]} days`} selected={j.plan.pace === p}
              onPress={() => !busy && p !== j.plan.pace && act(() => setPace(j.plan, p, profile))} />
          ))}
        </View>
        <Text style={type.small}>Changes the rest of this week and your calorie target. Load still follows how your weeks go.</Text>
      </GlassCard>

      {j.targets && (
        <GlassCard style={{ gap: space.sm }}>
          <Text style={type.label}>Daily estimate</Text>
          <Text style={[type.number, { fontSize: 24 }]}>{j.targets.kcal.toLocaleString('en-US')} kcal · {j.targets.proteinG} g protein</Text>
          {j.targets.warnings.map((w) => <Text key={w} style={[type.small, { color: color.accent }]}>{w}</Text>)}
          <Text style={type.small}>{NOT_MEDICAL_ADVICE}</Text>
        </GlassCard>
      )}

      {actionError && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{actionError}</Text>}
      {!j.pausedNow && (
        <Button variant="secondary" label={busy ? 'Saving…' : 'Pause (ill, travelling)'} onPress={() => !busy && act(() => setPaused(j.plan, true))} />
      )}
    </Screen>
  );
}

function StagePath({ stage }: { stage: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start' }} accessible accessibilityLabel={`Stage ${stage + 1} of 5: ${STAGES[stage]}`}>
      {STAGES.map((s, i) => {
        const done = i < stage, now = i === stage;
        return (
          <View key={s} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' }}>
              <View style={{ flex: 1, height: 2, backgroundColor: i === 0 ? 'transparent' : i <= stage ? color.accent : color.track }} />
              <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
                backgroundColor: done ? color.accentFill : 'transparent', borderWidth: 2,
                borderColor: done ? color.accentFill : now ? color.accent : color.line }}>
                {done && <Ionicons name="checkmark" size={14} color={color.onAccent} />}
                {now && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.accent }} />}
              </View>
              <View style={{ flex: 1, height: 2, backgroundColor: i === STAGES.length - 1 ? 'transparent' : i < stage ? color.accent : color.track }} />
            </View>
            <Text style={[type.small, { fontSize: 11, color: now ? color.accent : done ? color.text : color.muted, fontFamily: now ? font.bodyBold : font.body }]}>{s}</Text>
          </View>
        );
      })}
    </View>
  );
}

function WeekStrip({ week, today }: { week: PlannedDay[]; today: string }) {
  const monday = weekStart(today);
  return (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {WEEKDAYS.map((w, i) => {
        const date = addDays(monday, i);
        const day = week.find((d) => d.date === date);
        const isToday = date === today;
        return (
          <View key={w} accessible accessibilityLabel={`${w}: ${day ? (day.kind === 'test' ? 'test' : 'training') : 'rest'}${isToday ? ', today' : ''}`}
            style={{ flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: radius.md - 6,
              backgroundColor: day ? color.accentSoft : 'transparent', borderWidth: isToday ? 1 : 0, borderColor: color.accent }}>
            <Text style={[type.small, { fontSize: 11 }]}>{w}</Text>
            <Ionicons name={day ? (day.kind === 'test' ? 'stopwatch-outline' : 'barbell-outline') : 'moon-outline'} size={14}
              color={day ? color.accent : color.muted} />
          </View>
        );
      })}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <GlassCard style={{ flex: 1, gap: 2, paddingHorizontal: space.md }} accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={type.label}>{label}</Text>
      <Text style={[type.number, { fontSize: 20 }]}>{value}</Text>
    </GlassCard>
  );
}
