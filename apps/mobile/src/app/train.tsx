// Workout Plan: today's practice from the level plan (Beginner / Intermediate / Advanced), Day 1 -> 2 -> 3 -> repeat.
// Same plan as the web "Start workout". NO camera: you tick each set and enter what you really did (self-reported).
// No XP, no rank, no network: everything is saved on this phone only. Camera practice vs a BOT lives in Battle.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  clampAmount, exerciseMet, finishAtLevel, formatSeconds, goalMet, isPlanLevel, LEVEL_UP_STREAK, nextLevel, nextUp, phoneBests, PLAN_LEVEL_NAME, PLAN_LEVELS, planDay,
  PRACTICE_LABEL, progressText, SAFETY_NOTE, sessionStreak, setTarget, switchLevel, targetText, tickedResults, TRAIN_NOTE, WARM_UP, WEIGHT_SAFETY,
  type LevelProgress, type LevelState, type PhoneBest, type PlanExercise, type PlanLevel, type PlanResults, type PracticeSession,
} from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { ProgressBar } from '../components/ProgressBar';
import { clearDraft, loadDraft, loadPractice, recordPractice, saveDraft, saveProgress } from '../lib/practice';
import { allRecentSets } from '../lib/sets';
import { useAuth } from '../lib/auth';
import { activeTheme, color, font, glass, radius, space, touch, type } from '../theme';

type Sets = Record<string, number[]>;
type Checks = Record<string, boolean[]>;

const amount = (unit: PlanExercise['unit'], n: number) => (unit === 'seconds' ? formatSeconds(n) : `${n}`);

/** Counts up while running; Stop puts the seconds into the set and ticks it. */
function HoldTimer({ label, onStop }: { label: string; onStop: (s: number) => void }) {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (start === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [start]);
  const secs = start === null ? 0 : Math.max(0, Math.floor((now - start) / 1000));
  return (
    <Button
      variant={start === null ? 'secondary' : 'primary'}
      label={start === null ? 'Start timer' : `Stop · ${secs} s`}
      icon={<Ionicons name={start === null ? 'timer-outline' : 'stop'} size={18} color={start === null ? color.text : color.onAccent} />}
      onPress={() => {
        if (start === null) { setStart(Date.now()); setNow(Date.now()); return; }
        onStop(secs); setStart(null);
      }}
      a11yLabel={start === null ? `Start timer, ${label}` : `Stop timer at ${secs} seconds, ${label}`}
    />
  );
}

function StepButton({ sign, label, onPress }: { sign: '−' | '+'; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({
        width: touch + 4, height: touch + 4, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
        backgroundColor: glass.fill, borderWidth: glass.borderWidth, borderColor: glass.border, opacity: pressed ? 0.8 : 1,
      })}>
      <Text style={{ fontFamily: font.bodyBold, fontSize: 22, color: color.text }}>{sign}</Text>
    </Pressable>
  );
}

function SetRow({ ex, i, value, checked, onValue, onCheck }: {
  ex: PlanExercise; i: number; value: number; checked: boolean; onValue: (v: number) => void; onCheck: (c: boolean) => void;
}) {
  const secs = ex.unit === 'seconds';
  const step = secs ? 5 : 1;
  const name = `${ex.name}, set ${i + 1}`;
  return (
    <View style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: glass.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        {/* The whole "Set N done" row is the tap target. */}
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} aria-checked={checked}
          accessibilityLabel={`Set ${i + 1} done, ${ex.name}`} onPress={() => onCheck(!checked)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touch + 4, flexGrow: 1 }}>
          <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={28} color={checked ? color.mint : color.muted} />
          <Text style={[type.body, { fontFamily: font.bodyBold }]}>Set {i + 1} done</Text>
        </Pressable>
        <View accessibilityRole="adjustable" accessibilityLabel={`${name}: ${secs ? 'seconds held' : 'reps'}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <StepButton sign="−" label={`Less, ${name}`} onPress={() => onValue(clampAmount(ex.unit, value - step))} />
          <TextInput accessibilityLabel={`${secs ? 'Seconds' : 'Reps'}, ${name}`} keyboardType="number-pad" inputMode="numeric"
            value={String(value)} onChangeText={(t) => onValue(clampAmount(ex.unit, Number(t.replace(/\D/g, '') || 0)))}
            style={{
              width: 64, minHeight: touch + 4, textAlign: 'center', borderRadius: radius.md, color: color.text,
              fontFamily: font.bodyBold, fontSize: 18, backgroundColor: glass.fill, borderWidth: glass.borderWidth, borderColor: glass.border,
            }} />
          <Text style={type.small} accessibilityElementsHidden importantForAccessibility="no">{secs ? 's' : 'reps'}</Text>
          <StepButton sign="+" label={`More, ${name}`} onPress={() => onValue(clampAmount(ex.unit, value + step))} />
        </View>
      </View>
      {secs && <HoldTimer label={name} onStop={(s) => { onValue(clampAmount('seconds', s)); onCheck(true); }} />}
    </View>
  );
}

/** One stop on the timeline. The row opens and closes its sets; closed sets stay mounted so a running hold timer is not lost. */
function ExerciseCard({ ex, level, values, checks, setValue, setCheck, open, onToggle, onTop, last, counted = true }: {
  ex: PlanExercise; level: PlanLevel; values: number[]; checks: boolean[]; counted?: boolean;
  setValue: (i: number, v: number) => void; setCheck: (i: number, c: boolean) => void;
  open: boolean; onToggle: () => void; onTop: (y: number) => void; last?: boolean;
}) {
  const ticked = Array.from({ length: ex.sets }, (_, i) => !!checks[i]).filter(Boolean).length;
  const all = ticked === ex.sets;
  const met = counted && exerciseMet(ex, values.map((v, i) => (checks[i] ? v : null)));
  const tags = [ex.needsBar && 'Needs a bar', ex.weighted && 'Backpack', !counted && 'Warm-up'].filter(Boolean) as string[];
  return (
    <View onLayout={(e) => onTop(e.nativeEvent.layout.y)} style={{ flexDirection: 'row', gap: space.sm }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 20, alignItems: 'center' }}>
        <View style={{ height: 26, width: 2, backgroundColor: counted ? color.accent : 'transparent' }} />
        <Ionicons name={all ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={color.accent} />
        <View style={{ flex: 1, width: 2, backgroundColor: last ? 'transparent' : color.accent }} />
      </View>
      <GlassCard style={{ flex: 1, padding: 0, marginBottom: space.sm }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} onPress={onToggle}
          accessibilityLabel={`${ex.name}, target ${targetText(ex)}, ${ticked} of ${ex.sets} sets done`}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 72, padding: space.md, opacity: pressed ? 0.8 : 1 })}>
          <View style={{ width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: color.accentSoft }}>
            <Ionicons name={ex.unit === 'seconds' ? 'timer-outline' : counted ? 'barbell-outline' : 'body-outline'} size={22} color={color.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { fontFamily: font.bodyBold }]}>{ex.name}</Text>
            <Text style={type.small}>{targetText(ex)}{ticked > 0 ? ` · ${ticked} of ${ex.sets} done` : ''}</Text>
            {met && <Text style={[type.small, { color: color.mint }]}>Target reached</Text>}
            {tags.length > 0 && <Text style={[type.small, { color: color.accent }]}>{tags.join(' · ')}</Text>}
          </View>
          <Ionicons name={open ? 'chevron-up-circle-outline' : 'chevron-forward-circle-outline'} size={26} color={color.text} />
        </Pressable>
        <View style={{ display: open ? 'flex' : 'none', gap: space.sm, paddingHorizontal: space.md, paddingBottom: space.md }}>
          <Text style={type.small}>{ex.tip}</Text>
          {ex.alt ? <Text style={type.small}>{ex.alt}</Text> : null}
          {counted && ex.weighted && level !== 'advanced' && <Text style={[type.small, { color: color.text }]} accessibilityRole="text">{WEIGHT_SAFETY}</Text>}
          {Array.from({ length: ex.sets }, (_, i) => (
            <SetRow key={i} ex={ex} i={i} value={values[i] ?? setTarget(ex, i)} checked={!!checks[i]}
              onValue={(v) => setValue(i, v)} onCheck={(c) => setCheck(i, c)} />
          ))}
        </View>
      </GlassCard>
    </View>
  );
}

/** Back arrow, centred title. Opened from the tab bar there is nothing to go back to: it goes Home. */
function Header() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
        style={{ width: touch, height: touch, justifyContent: 'center' }}>
        <Ionicons name="chevron-back" size={26} color={color.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[type.body, { flex: 1, textAlign: 'center', fontFamily: font.bodyBold, fontSize: 19, lineHeight: 26 }]}>Workout Plan</Text>
      <View style={{ width: touch }} />
    </View>
  );
}

/** "Your best" from sets really saved on this phone. Empty data -> an honest empty state, never a made-up number. */
function PhoneBests({ list }: { list: PhoneBest[] | null }) {
  return (
    <GlassCard style={{ gap: space.sm }}>
      <Text style={type.h3} accessibilityRole="header">Your best on this phone</Text>
      {list === null ? <Text style={type.small}>Loading…</Text>
        : list.length === 0 ? <Text style={type.small}>No sets saved on this phone yet. Finish a session or a camera match and your best shows here.</Text>
        : list.map((b) => (
          <View key={b.key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm, minHeight: 32, alignItems: 'center' }}>
            <Text style={[type.body, { flexShrink: 1 }]}>{b.name}</Text>
            <Text style={type.small}>
              {[b.camera !== null && `Camera ${amount(b.unit, b.camera)}`, b.self !== null && `Self-reported ${amount(b.unit, b.self)}`].filter(Boolean).join(' · ')}
            </Text>
          </View>
        ))}
      <Text style={type.small}>Camera = valid reps from your last 5 camera matches. Self-reported = ticked sets you entered here.</Text>
    </GlassCard>
  );
}

type Finished = { met: boolean; missed: string[]; after: LevelState; leveledUp: boolean; streak: number };

function FinishView({ f, onAgain }: { f: Finished; onAgain: () => void }) {
  return (
    <Screen>
      <View style={{ gap: space.xs }}>
        <Text style={type.label}>{PRACTICE_LABEL}</Text>
        <Heading text={f.met ? 'Goal met' : 'Goal not met'} highlight={f.met ? 'met' : 'not met'} />
      </View>
      <GlassCard style={{ gap: space.sm }}>
        {f.leveledUp
          ? <Text style={type.body}><Text style={{ fontFamily: font.bodyBold }}>Level up!</Text> You’re now {PLAN_LEVEL_NAME[f.after.level]}. Next time starts at Day {f.after.nextDay}.</Text>
          : <Text style={type.body}><Text style={{ fontFamily: font.bodyBold }}>{PLAN_LEVEL_NAME[f.after.level]}</Text> · {progressText(f.after)}</Text>}
        {!f.met && f.missed.length > 0 && <Text style={type.small}>Below target: {f.missed.join(', ')}. The count goes back to 0, your level stays.</Text>}
        {f.met && !f.leveledUp && f.after.level !== 'advanced' && <Text style={type.small}>Hit every target 3 sessions in a row to move up.</Text>}
        <Text style={type.small}>Next: Day {f.after.nextDay} of 3 · Practice streak: {f.streak} {f.streak === 1 ? 'day' : 'days'}</Text>
        <Text style={type.small} accessibilityLiveRegion="polite">Saved on this phone.</Text>
        <Text style={type.small}>Practice is self-reported, so it doesn’t change your rank.</Text>
      </GlassCard>
      <Button label="See next session" onPress={onAgain} />
    </Screen>
  );
}

export default function Train() {
  const { profile } = useAuth();
  const [progress, setProgress] = useState<LevelProgress | null>(null);
  const state = progress?.current;
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [bests, setBests] = useState<PhoneBest[] | null>(null);
  const [sets, setSets] = useState<Sets>({});
  const [checks, setChecks] = useState<Checks>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const listTop = useRef(0);
  const tops = useRef<Record<string, number>>({});

  useEffect(() => {
    let live = true;
    (async () => {
      const [p, recent] = await Promise.all([loadPractice(isPlanLevel(profile?.level) ? profile.level : undefined), allRecentSets()]);
      const d = await loadDraft(p.progress.current.level, p.progress.current.nextDay);
      if (!live) return;
      setSets((d?.results ?? {}) as Sets);
      setChecks(d?.checked ?? {});
      setSessions(p.sessions);
      setBests(phoneBests(recent, p.sessions));
      setProgress(p.progress);
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the in-progress sets if the app is closed mid-session.
  useEffect(() => {
    if (!state || (!Object.keys(sets).length && !Object.keys(checks).length)) return;
    void saveDraft({ level: state.level, day: state.nextDay, results: sets as PlanResults, checked: checks });
  }, [sets, checks]); // eslint-disable-line react-hooks/exhaustive-deps

  if (finished) return <FinishView f={finished} onAgain={() => setFinished(null)} />;
  if (!progress || !state) {
    return (
      <Screen>
        <Header />
        <Text style={type.small} accessibilityLiveRegion="polite">Loading your plan…</Text>
      </Screen>
    );
  }

  const day = planDay(state.level, state.nextDay);
  const valuesOf = (ex: PlanExercise) => Array.from({ length: ex.sets }, (_, i) => sets[ex.key]?.[i] ?? setTarget(ex, i));
  const setValue = (key: string) => (i: number, v: number) =>
    setSets((s) => { const a = [...(s[key] ?? [])]; a[i] = v; return { ...s, [key]: a }; });
  const setCheck = (key: string) => (i: number, c: boolean) =>
    setChecks((s) => { const a = [...(s[key] ?? [])]; a[i] = c; return { ...s, [key]: a }; });
  const streak = sessionStreak(sessions);

  // Another level: its own day and ticks come back as you left them.
  const pickLevel = async (level: PlanLevel) => {
    if (busy || level === state.level) return;
    setBusy(true);
    setError(null);
    const next = switchLevel(progress, level);
    const d = await loadDraft(level, next.current.nextDay);
    const saved = await saveProgress(next);
    setSets((d?.results ?? {}) as Sets);
    setChecks(d?.checked ?? {});
    setProgress(next);
    setOpenKey(null);
    setBusy(false);
    if (!saved) setError('Could not save this level on the phone (storage full or blocked).');
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    const results = tickedResults(day, sets, checks);
    const met = goalMet(day, results);
    const { progress: next, leveledUp } = finishAtLevel(progress, met);
    const after = next.current;
    const r = await recordPractice(sessions, { level: state.level, day: state.nextDay, goalMet: met, results }, next);
    setBusy(false);
    if (!r.saved) {
      // Honest: nothing moves on unless the phone really stored it. The sets stay so you can try again.
      setError('Could not save on this phone (storage full or blocked). Your sets are still here; try Finish again.');
      return;
    }
    await clearDraft(state.level);
    setSessions(r.sessions);
    setBests(phoneBests(await allRecentSets(), r.sessions));
    setProgress(next);
    setSets({}); setChecks({}); setOpenKey(null);
    setFinished({
      met, after, leveledUp,
      missed: day.exercises.filter((ex) => !exerciseMet(ex, results[ex.key])).map((ex) => ex.name),
      streak: sessionStreak(r.sessions),
    });
  };

  const list = [WARM_UP, ...day.exercises];
  const next = nextUp(list, checks, openKey);
  const started = Object.values(checks).some((c) => c.some(Boolean));
  const openNext = () => {
    if (!next) return;
    setOpenKey(next);
    // After the layout settles: the card that just closed above changes where this one starts.
    setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, listTop.current + (tops.current[next] ?? 0) - space.md), animated: true }), 80);
  };
  const setCount = day.exercises.reduce((sum, ex) => sum + ex.sets, 0);
  const finishButton = (variant: 'primary' | 'secondary') => <Button variant={variant} label={busy ? 'Saving…' : 'Finish session'} onPress={busy ? undefined : finish} />;
  const dark = activeTheme() === 'dark';

  return (
    // key: its own ScrollView, not the one the loading screen mounted without a ref.
    <Screen key="plan" scrollRef={scroll} footer={next === null ? finishButton('primary') : (
      <Button label={started || openKey ? `Next: ${list.find((ex) => ex.key === next)?.name}` : 'Start Workout'} onPress={openNext}
        icon={<Ionicons name="play" size={18} color={color.onAccent} />} />
    )}>
      <Header />

      <View accessibilityLabel="Level" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {PLAN_LEVELS.map((l) => <Chip key={l} label={PLAN_LEVEL_NAME[l]} selected={l === state.level} onPress={() => void pickLevel(l)} />)}
      </View>

      <GlassCard style={{ padding: 0, overflow: 'hidden' }}>
        <LinearGradient colors={[color.accentSoft, dark ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0)']} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={{ padding: space.lg, gap: space.sm }}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', right: -14, top: -10, opacity: 0.16 }}>
            <Ionicons name="barbell" size={150} color={color.accent} />
          </View>
          <Text style={[type.small, { color: color.text }]}>Day {state.nextDay} of 3 · {PLAN_LEVEL_NAME[state.level]}</Text>
          <Text style={type.title}>{day.title}</Text>
          <Text style={[type.small, { color: color.text }]}>{progressText(state)}</Text>
          {nextLevel(state.level) && (
            <>
              <ProgressBar value={state.hitStreak} max={LEVEL_UP_STREAK} label={progressText(state)} />
              <Text style={type.small}>Hit every target {LEVEL_UP_STREAK} sessions in a row to move up.</Text>
            </>
          )}
          <Text style={type.small}>Practice streak: {streak} {streak === 1 ? 'day' : 'days'}</Text>
        </LinearGradient>
      </GlassCard>

      <View style={{ gap: 2 }}>
        <Text style={[type.body, { fontFamily: font.bodyBold, fontSize: 18 }]} accessibilityRole="header">Today’s Routine</Text>
        <Text style={type.small}>{day.exercises.length} exercises · {setCount} sets · {PRACTICE_LABEL}</Text>
      </View>

      <View onLayout={(e) => { listTop.current = e.nativeEvent.layout.y; }}>
        {list.map((ex, i) => (
          <ExerciseCard key={`${state.level}-${state.nextDay}-${ex.key}`} ex={ex} level={state.level} counted={ex !== WARM_UP} values={valuesOf(ex)}
            checks={checks[ex.key] ?? []} setValue={setValue(ex.key)} setCheck={setCheck(ex.key)} last={i === list.length - 1}
            open={openKey === ex.key} onToggle={() => setOpenKey(openKey === ex.key ? null : ex.key)} onTop={(y) => { tops.current[ex.key] = y; }} />
        ))}
      </View>

      {error && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="assertive">{error}</Text>}
      {next !== null && finishButton('secondary')}

      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.small}>Tick each set when you finish it and set the number you really did. Goal met = every exercise reaches the low end of its target. {SAFETY_NOTE}</Text>
        <Text style={type.small}>{TRAIN_NOTE}</Text>
        {state.level === 'advanced' && <Text style={[type.small, { color: color.text }]}><Text style={{ fontFamily: font.bodyBold }}>Weights:</Text> {WEIGHT_SAFETY}</Text>}
      </GlassCard>

      <PhoneBests list={bests} />

      <Pressable accessibilityRole="link" accessibilityLabel="Camera matches are in Battle" onPress={() => router.replace('/battle')}
        style={{ minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <Ionicons name="flash-outline" size={16} color={color.accent} />
        <Text style={[type.small, { color: color.accent }]}>Want the camera to count your reps? Go to Battle</Text>
      </Pressable>
    </Screen>
  );
}
