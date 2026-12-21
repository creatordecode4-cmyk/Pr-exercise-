// AI Referee: setup check -> live set -> upload -> summary.
// Practice vs BOT (?bot=1): the same camera referee, but nothing goes to the server (no session, no upload, no XP,
// no rank); the bot's score comes from its schedule, fixed before the match (lib/arena).
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BOT_CAMERA_COPY, BOT_PRACTICE_NOTE, autoCountdownDue, finalCountdown, canPlayWithoutCamera, countdownLeft, formatSeconds, isBetaMatchExercise, matchFlags, playerScore, prestartMode, referee, startButton, type PrestartMode } from '@pr/core';
import { ApproximateButton, MatchSpot } from '../../components/MatchCheck';
// Camera + pose model load only when a set starts, not at app start (keeps launch light).
const PoseSource = lazy(() => import('../../pose/PoseSource').then((m) => ({ default: m.PoseSource })));
import type { PoseSourceHandle, SourceInfo } from '../../pose/types';
import { Skeleton } from '../../components/Skeleton';
import { Button } from '../../components/Button';
import { CameraError } from '../../components/CameraError';
import { usePhoneMotion } from '../../lib/motion';
import { finishSet, rememberSet, setLastSet, startBattleSet, startSession } from '../../lib/sets';
import { getBotMatch, setBotMatch, setBotResult, type BotMatch } from '../../lib/arena';
import { BotName, RaceBars } from '../../components/BotPanels';
import { SetupChecks } from '../../components/SetupChecks';
import { PositionPanel } from '../../components/PositionPanel';
import { PushupGuide, usePushupGuide } from '../../components/PushupGuide';
import { useAuth } from '../../lib/auth';
import { useLiveBattle } from '../../lib/live';
import { LiveLobby, LiveCountdown, LiveOpponent } from '../../components/LivePanels';
import { saveRecording } from '../../lib/recording';
import { rememberCountReport } from '../../lib/countReport';
import { color, font, glass, radius, space, touch, type } from '../../theme';
import { markSetStarted, useCameraConsent } from '../../lib/safety';
import { SafetyNote } from '../../components/SafetyNote';
import { FirstSetConsent } from '../../components/FirstSetConsent';

// 'ready' = live battle: pressed Ready, waiting for the server's start time.
// 'position' = a match: "Get in position" (up to 15 s) BEFORE the match clock and the BOT start.
type Stage = 'setup' | 'position' | 'starting' | 'ready' | 'live' | 'paused' | 'saving';
const UI_EVERY_MS = 33; // redraw at most ~30 times a second

export default function Referee() {
  const { exercise: id, battle, seconds, live, bot: botParam } = useLocalSearchParams<{ exercise: string; battle?: string; seconds?: string; live?: string; bot?: string }>();
  const ex = referee.EXERCISES[id ?? ''];
  const bot = botParam === '1' ? getBotMatch() : null;
  const consent = useCameraConsent();
  // The camera does not start until the one-time consent is given.
  if (consent.state === 'loading') return <View style={{ flex: 1, backgroundColor: color.bg }} />;
  if (consent.state === 'needed') return <FirstSetConsent onAccept={consent.accept} />;
  if (!ex) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: color.bg, padding: space.xl, gap: space.lg, justifyContent: 'center' }}>
        <Text style={type.h3}>The referee doesn't know this exercise yet.</Text>
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }
  // The practice match lives in memory only: after an app restart it is gone, so go back to the Arena.
  if (botParam === '1' && (!bot || bot.exerciseId !== ex.id)) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: color.bg, padding: space.xl, gap: space.lg, justifyContent: 'center' }}>
        <Text style={type.h3}>This practice match is no longer open.</Text>
        <Button label="Back to the Arena" variant="secondary" onPress={() => router.replace('/battle')} />
      </SafeAreaView>
    );
  }
  if (bot) return <RefereeFor ex={ex} battle={null} bot={bot} />;
  // Battle mode: a fixed time limit set by the battle (the server re-checks it). No pause, no early finish.
  const limit = battle ? Number(seconds) : NaN;
  return <RefereeFor ex={ex} battle={battle && limit > 0 ? { id: battle, ms: limit * 1000, live: live === '1' } : null} />;
}

function RefereeFor({ ex, battle, bot = null }: { ex: referee.Exercise; battle: { id: string; ms: number; live: boolean } | null; bot?: BotMatch | null }) {
  // Battle or practice match: a fixed time limit, no pause, no early finish.
  const limitMs = battle?.ms ?? (bot ? bot.seconds * 1000 : null);
  const cam = useRef<PoseSourceHandle>(null);
  const { session: auth } = useAuth();
  const lv = useLiveBattle(battle?.live ? battle.id : null, auth?.user.id);
  const [stage, setStage] = useState<Stage>('setup');
  const [info, setInfo] = useState<SourceInfo | null>(null);
  // The camera's fatal report (after PoseSource's own retry). Shown above everything; camKey re-mounts it.
  const [camFail, setCamFail] = useState<string | null>(null);
  const [camKey, setCamKey] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [frame, setFrame] = useState<referee.Frame | null>(null);
  const [checks, setChecks] = useState<referee.SetupCheck[] | null>(null);
  const [live, setLive] = useState<referee.Live | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  // Under 15 pose results per second for 3 s (measured in PoseSource): "Phone is slow or hot". No rule changes.
  const [slow, setSlow] = useState(false);
  const [record, setRecord] = useState(false);
  const [nativeOverlay, setNativeOverlay] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const phoneMotion = usePhoneMotion(stage === 'setup' || stage === 'position');
  const motion = useRef(phoneMotion);
  motion.current = phoneMotion;

  const setupFrames = useRef<referee.Frame[]>([]);
  const session = useRef<ReturnType<typeof referee.createSession> | null>(null);
  const sessionId = useRef<string | null>(null);
  const recorded = useRef<referee.Frame[]>([]);
  const lastUi = useRef(0);
  const lastCheck = useRef(0);
  const lastRep = useRef<referee.RepEvent | null>(null);
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const clock = useRef({ runMs: 0, since: 0 });
  const finishRef = useRef<() => void>(() => undefined);
  // Practice vs BOT: the checks are advice only and a 3 s countdown starts the match (by itself once all checks pass).
  const mode: PrestartMode = prestartMode({ bot, battle });
  const [countFrom, setCountFrom] = useState<number | null>(null);
  const [countNow, setCountNow] = useState(0);
  const autoUsed = useRef(false);
  // Match: the player skipped the camera check ("approximate count"). Sent as a flag: the server marks the battle
  // for review (no XP until a reviewer clears it).
  const approx = useRef(false);
  // Get in position (matches): the clock, the BOT schedule and (ranked) the server set start only when this is done.
  const [posGate, setPosGate] = useState<referee.PositionGate | null>(null);
  const afterPosition = useRef<() => void>(() => undefined);
  const checksRef = useRef<referee.SetupCheck[] | null>(null);
  checksRef.current = checks;
  const infoRef = useRef<SourceInfo | null>(null);
  infoRef.current = info;
  // First push-up set on this phone: a one-time "how to film it" card (remembered on the phone).
  const guide = usePushupGuide(ex.id);

  // Live set timer (excludes pauses) and fps readout. A battle set ends itself when time is up.
  useEffect(() => {
    const t = setInterval(() => {
      const c = clock.current;
      if (stageRef.current === 'live') {
        const ms = c.runMs + (Date.now() - c.since);
        setElapsed(ms);
        if (limitMs && ms >= limitMs) finishRef.current();
      }
      setFps(cam.current?.fps() ?? null);
      setSlow(cam.current?.fpsStats().slow ?? false);
    }, limitMs ? 200 : 500);
    return () => clearInterval(t);
  }, [limitMs]);

  const onFrame = useCallback((f: referee.Frame) => {
    const s = stageRef.current;
    const now = Date.now();
    if ((s === 'setup' || s === 'position') && info) {
      const w = setupFrames.current;
      w.push(f);
      while (w.length && f.t - w[0].t > referee.MATCH_SETUP.WINDOW_MS) w.shift();
      if (now - lastCheck.current > 200) {
        lastCheck.current = now;
        // Faster, gentler pre-start thresholds (about 0.5 s hold). The referee's own rep checks are unchanged.
        setChecks(referee.checkSetup(ex, w, { aspect: info.aspect, phoneMotion: motion.current, tuning: referee.MATCH_SETUP }));
      }
    } else if (s === 'live' && session.current) {
      const l = session.current.push(f);
      if (record) recorded.current.push(f);
      if (now - lastUi.current > UI_EVERY_MS || l.lastRep !== lastRep.current) setLive(l); // never miss a rep result
      if (battle?.live && l.lastRep && l.lastRep !== lastRep.current && sessionId.current) lv.sendRep(sessionId.current, l.lastRep);
      lastRep.current = l.lastRep;
    }
    if (now - lastUi.current > UI_EVERY_MS) {
      lastUi.current = now;
      setFrame(f);
    }
  }, [ex, info, record, battle?.live, lv.sendRep]);

  const ready = checks !== null && referee.setupPassed(checks);

  const start = async (approximate = false) => {
    markSetStarted();
    if (!info) return;
    // Practice vs BOT may start with failed checks (advice only); everything else needs them passed.
    if (mode === 'required' && !(ready || (battle && approximate))) return;
    approx.current = !ready && approximate;
    setError(null);
    // Matches: get in position first. The server set (ranked) is opened only after it, so its timing is unchanged.
    if (limitMs) enterPosition(() => void openAndBegin());
    else void openAndBegin();
  };
  const openAndBegin = async () => {
    const i = infoRef.current;
    if (!i) { setStage('setup'); return; }
    if (bot) return begin(i); // practice vs BOT: no server session
    setStage('starting');
    try {
      sessionId.current = battle ? await startBattleSet(battle.id) : await startSession(ex.id);
    } catch (e) {
      setError(`Can't start the set: ${e instanceof Error ? e.message : String(e)}. Check your connection and try again.`);
      setStage('setup');
      return;
    }
    begin(infoRef.current ?? i);
  };
  const enterPosition = (next: () => void) => {
    afterPosition.current = next;
    setPosGate(referee.startPositionGate(Date.now()));
    setStage('position');
  };
  // The get-in-position phase: both chips green ~1 s, "I'm ready", or 15 s.
  useEffect(() => {
    if (stage !== 'position') return;
    const t = setInterval(() => setPosGate((g) => g && referee.stepPositionGate(g, Date.now(), referee.positionChips(checksRef.current))), 100);
    return () => clearInterval(t);
  }, [stage]);
  useEffect(() => {
    if (stage !== 'position' || !posGate?.done) return;
    setPosGate(null);
    afterPosition.current();
  }, [stage, posGate?.done]);
  const imReady = () => setPosGate((g) => g && referee.stepPositionGate(g, Date.now(), referee.positionChips(checksRef.current), true));
  const begin = (i: SourceInfo) => {
    session.current = referee.createSession(ex, i.aspect);
    recorded.current = [];
    cam.current?.resetFps(); // this set's own camera speed, for the "Wrong count?" report
    clock.current = { runMs: 0, since: Date.now() };
    setElapsed(0);
    setLive(session.current.live);
    setStage('live');
  };

  // Live: Ready opens your session on the server; the set begins at the server's start time (same moment on both phones).
  const getReady = async (approximate = false) => {
    markSetStarted();
    if (!info || !(ready || approximate)) return;
    approx.current = !ready && approximate;
    setError(null);
    // Get in position first; Ready (and the server's synced start) comes after it, unchanged.
    enterPosition(() => void sendReady());
  };
  const sendReady = async () => {
    setStage('starting');
    try {
      sessionId.current = await lv.ready();
      setStage('ready');
    } catch (e) {
      setError(`Can't get ready: ${e instanceof Error ? e.message : String(e)}`);
      setStage('setup');
    }
  };
  // Practice countdown: once all checks pass it starts by itself (once per screen); Start / Start anyway starts it too.
  const counting = countFrom !== null;
  useEffect(() => {
    if (stage !== 'setup' || !info || guide.open) return;
    if (autoCountdownDue({ mode, ready, autoUsed: autoUsed.current, counting })) {
      autoUsed.current = true;
      setCountFrom(Date.now());
    }
  }, [mode, ready, counting, stage, info, guide.open]);
  useEffect(() => {
    if (countFrom === null) return;
    setCountNow(Date.now());
    const t = setInterval(() => {
      const now = Date.now();
      setCountNow(now);
      if (countdownLeft(countFrom, now) === 0) {
        clearInterval(t);
        setCountFrom(null);
        void start(false);
      }
    }, 100);
    return () => clearInterval(t);
  }, [countFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  const onStartPress = () => {
    if (mode === 'advice') { autoUsed.current = true; setCountFrom(Date.now()); } else void start(false);
  };
  const cancelCount = () => { autoUsed.current = true; setCountFrom(null); };

  const livePhase = lv.phase.phase;
  useEffect(() => {
    if (!battle?.live || !info || stageRef.current !== 'ready' || livePhase !== 'live' || lv.phase.phase !== 'live') return;
    session.current = referee.createSession(ex, info.aspect);
    recorded.current = [];
    cam.current?.resetFps();
    lastRep.current = null;
    clock.current = { runMs: 0, since: Date.now() - lv.phase.elapsedMs }; // aligned to the server start
    setLive(session.current.live);
    setStage('live');
  }, [livePhase]); // eslint-disable-line react-hooks/exhaustive-deps

  const pause = () => {
    clock.current.runMs += Date.now() - clock.current.since;
    setStage('paused');
  };
  const resume = () => {
    clock.current.since = Date.now();
    setStage('live');
  };

  const finish = async () => {
    if (!session.current || (!bot && !sessionId.current) || !info || stageRef.current === 'saving') return;
    stageRef.current = 'saving'; // the timer may call this again before React re-renders
    setStage('saving');
    const result = session.current.finish();
    const valid = result.reps.filter((r) => r.valid).length;
    // "Wrong count?" on the result screen: kept on this phone only; the user decides whether to share it.
    const camFps = cam.current?.fpsStats() ?? { avg: null, min: null };
    rememberCountReport(bot ? 'bot' : battle ? `battle:${battle.id}` : `solo:${sessionId.current ?? ''}`, {
      exerciseId: ex.id, mode: bot ? 'bot' : battle ? 'battle' : 'solo', fps: { avg: camFps.avg, min: camFps.min },
      reps: result.reps, pausedMs: result.pausedMs });
    void rememberSet(ex.id, valid, ex.kind === 'hold' ? valid * ex.secondsPerRep : 0); // on this phone only (bot target)
    if (bot) {
      // Practice vs BOT: nothing is uploaded, no XP, no rank. The bot's final score is its whole fixed schedule.
      setBotResult({ match: bot, you: playerScore(ex.id, valid), bot: bot.schedule.length,
        why: ex.kind === 'reps' ? referee.whyBreakdown(result.reps, result.pausedMs) : null });
      setBotMatch(null);
      router.replace('/arena-result');
      return;
    }
    let recordingSaved: string | null = null;
    if (record && recorded.current.length) {
      recordingSaved = await saveRecording({
        synthetic: false,
        fps: fps ?? 0,
        exercise: ex.id,
        aspect: info.aspect,
        device: `${Platform.OS} ${Platform.Version}`,
        recordedAt: new Date().toISOString(),
        frames: recorded.current,
      }).catch((e) => `not saved: ${String(e)}`);
    }
    const base = { exerciseId: ex.id, exerciseName: ex.name, kind: ex.kind, secondsPerRep: ex.kind === 'hold' ? ex.secondsPerRep : 0,
      result, sessionId: sessionId.current!, recordingSaved };
    setLastSet({ ...base, upload: null });
    const upload = await finishSet({ sessionId: sessionId.current!, exerciseId: ex.id, reps: result.reps,
      // Approximate: the camera check was skipped, or reps were counted without the legs in view (knee push-ups not ruled out).
      flags: battle ? matchFlags(result.flags, approx.current || result.approximate === true) : result.flags,
      battleId: battle?.id, live: battle?.live });
    setLastSet({ ...base, upload });
    router.replace(battle ? `/battle-result/${battle.id}` : '/set-summary');
  };
  finishRef.current = finish;

  const isLive = stage === 'live' || stage === 'paused';
  const bad = isLive && live ? live.badParts : [];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }} edges={['top', 'bottom']}>
      <View style={{ flex: 1 }} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        <Suspense fallback={<View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={color.accent} accessibilityLabel="Starting the camera" /></View>}>
        <PoseSource
          key={camKey}
          ref={cam}
          style={{ flex: 1 }}
          detecting={stage !== 'saving' && stage !== 'paused'}
          onFrame={onFrame}
          onInfo={setInfo}
          onFatal={setCamFail}
          nativeOverlay={nativeOverlay}
        >
          {info && <Skeleton frame={frame} aspect={info.aspect} mirrored={info.mirrored} width={size.w} height={size.h} bad={bad} />}
        </PoseSource>
        </Suspense>

        {/* Everything below sits over the camera; a camera failure replaces all of it. */}
        {camFail ? (
          <CameraError report={camFail} onBack={() => router.back()}
            onPlayWithoutCamera={canPlayWithoutCamera({ bot, battle }) ? () => router.replace('/tap-match') : undefined}
            onRetry={() => { setCamFail(null); setInfo(null); setCamKey((k) => k + 1); }} />
        ) : <>
        {/* Top bar */}
        <View style={{ position: 'absolute', top: space.md, left: space.md, right: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <IconButton name="close" label={battle?.live && stage === 'ready' ? 'Leave the live battle' : 'Leave without saving'} onPress={() => router.back()} disabled={isLive || stage === 'saving'} />
          <View style={{ flex: 1 }}>
            <Text style={[type.h3, { color: color.camText, textShadowColor: '#000', textShadowRadius: 4 }]}>{ex.name}</Text>
            {ex.tuning === 'untuned' && <Text style={[type.small, { color: color.camText, textShadowColor: '#000', textShadowRadius: 4 }]}>Beta: thresholds not tuned yet</Text>}
            {(battle || bot) && isBetaMatchExercise(ex.id) && <Text style={[type.small, { color: color.camText, textShadowColor: '#000', textShadowRadius: 4 }]}>Beta match: the camera count is less sure</Text>}
          </View>
          {__DEV__ && <Text style={[type.small, { color: color.camText }]} accessibilityLabel={`Frames per second ${fps ?? 'unknown'}`}>{fps === null ? '— fps' : `${Math.round(fps)} fps`}</Text>}
          <IconButton name="camera-reverse-outline" label="Switch camera" onPress={() => cam.current?.flip()} disabled={isLive} />
        </View>

        {slow && stage !== 'saving' && stage !== 'paused' && <SlowChip top={isLive ? (bot ? 150 : 72) + 88 : 72} />}
        {battle?.live && stage === 'ready' && lv.phase.phase === 'countdown' && <LiveCountdown n={lv.phase.n} />}
        {battle?.live && stage !== 'position' && (stage === 'setup' || stage === 'starting' || stage === 'ready')
          ? <LiveLobby lv={lv} me={auth?.user.id ?? ''} checks={checks} setupOk={ready} stage={stage} error={error} onReady={() => getReady(false)}
              onApproximate={() => getReady(true)} spot={<MatchSpot id={ex.id} />} camera={ex.camera} />
          : stage === 'position'
          ? <PositionPanel chips={referee.positionChips(checks)} secondsLeft={posGate ? referee.positionSecondsLeft(posGate, Date.now()) : 0}
              onReady={imReady} exerciseName={ex.name} />
          : stage === 'setup' && guide.open
          ? <PushupGuide onDone={guide.done} />
          : stage === 'setup' || stage === 'starting'
          ? <SetupPanel ex={ex} battleSeconds={limitMs ? limitMs / 1000 : null} bot={bot} checks={checks} ready={ready} starting={stage === 'starting'} error={error}
              mode={mode} countLeft={countFrom === null ? null : countdownLeft(countFrom, countNow)} onCancelCount={cancelCount}
              onStart={onStartPress}
              onApproximate={battle ? () => start(true) : null}
              dev={__DEV__ ? { record, setRecord, nativeOverlay, setNativeOverlay } : null} />
          : <LiveHud ex={ex} live={live} elapsed={elapsed} limitMs={limitMs} stage={stage} recording={record} practice={!!bot}
              onPause={pause} onResume={resume} onFinish={finish}
              race={bot ? <RaceBars m={bot} elapsed={elapsed} you={playerScore(ex.id, live?.valid ?? 0)} /> : null}
              opponent={battle?.live ? <LiveOpponent lv={lv} me={auth?.user.id ?? ''} mine={live} /> : null} />}
        </>}
      </View>
    </SafeAreaView>
  );
}

function SetupPanel({ ex, battleSeconds, bot, checks, ready, starting, error, mode, countLeft, onCancelCount, onStart, onApproximate, dev }: {
  ex: referee.Exercise;
  battleSeconds: number | null;
  /** Practice vs BOT: who you play (with the BOT badge). */
  bot: BotMatch | null;
  checks: referee.SetupCheck[] | null;
  ready: boolean;
  starting: boolean;
  error: string | null;
  /** advice: practice vs BOT, Start always on; required: battles and solo sets. */
  mode: PrestartMode;
  /** Practice countdown: seconds left, or null when not counting. */
  countLeft: number | null;
  onCancelCount: () => void;
  onStart: () => void;
  /** Battle only: start without a passed camera check (approximate, flagged). */
  onApproximate: (() => void) | null;
  dev: { record: boolean; setRecord: (v: boolean) => void; nativeOverlay: boolean; setNativeOverlay: (v: boolean) => void } | null;
}) {
  // Small panel: header, the failed checks (max 3 lines), stop-if-pain, Start. Phone-spot tips fold away.
  const [tips, setTips] = useState(false);
  const btn = startButton(mode, ready, starting);
  if (countLeft !== null) {
    return (
      <View style={[panel(), { bottom: space.md, alignItems: 'center' }]} accessible accessibilityLiveRegion="assertive"
        accessibilityLabel={`Starting in ${countLeft}`}>
        <Text style={type.label}>Starting</Text>
        <Text style={[type.number, { fontSize: 64, color: color.accent }]}>{countLeft || 'Go'}</Text>
        {mode === 'advice' && !ready && <Text style={type.small}>Some camera checks still fail: the count may be less sure.</Text>}
        <Button label="Cancel" variant="secondary" style={{ alignSelf: 'stretch' }} onPress={onCancelCount} />
      </View>
    );
  }
  return (
    <View style={[panel(), { bottom: space.md, gap: space.sm }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Text style={type.label}>{bot ? `Practice · ${battleSeconds} s · vs` : battleSeconds ? `Battle · ${battleSeconds} s` : 'Before you start'}</Text>
        {bot && <BotName name={bot.name} />}
      </View>
      <SetupChecks checks={checks} advice={mode === 'advice'} />
      <SafetyNote compact />
      {error && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={btn.label === 'Start' ? 'Start set' : btn.label}
        accessibilityHint={mode === 'advice' ? 'Starts a 3 second countdown' : undefined}
        accessibilityState={{ disabled: !btn.enabled }}
        disabled={!btn.enabled}
        onPress={onStart}
        style={{ minHeight: touch + 8, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
          backgroundColor: btn.enabled ? color.accentFill : color.track }}
      >
        <Text style={{ fontFamily: font.bodyBold, fontSize: 15, color: btn.enabled ? color.onAccent : color.muted }}>{btn.label}</Text>
      </Pressable>
      {onApproximate && checks && !ready && <ApproximateButton onPress={onApproximate} disabled={starting} />}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: tips }} onPress={() => setTips(!tips)}
        style={{ minHeight: 36, justifyContent: 'center' }}>
        <Text style={[type.small, { color: color.blue }]}>{tips ? 'Hide setup tips' : 'Setup tips'}</Text>
      </Pressable>
      {tips && (
        <View style={{ gap: space.xs }}>
          {battleSeconds ? <MatchSpot id={ex.id} copy={bot ? BOT_CAMERA_COPY : undefined} /> : <Text style={type.small}>{ex.camera}</Text>}
          {bot && <Text style={type.small}>{BOT_PRACTICE_NOTE}</Text>}
        </View>
      )}
      {dev && (
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <DevToggle label="Record fixture" on={dev.record} set={dev.setRecord} />
          <DevToggle label="Library overlay" on={dev.nativeOverlay} set={dev.setNativeOverlay} />
        </View>
      )}
    </View>
  );
}

/** How long the "it ends when the time is up" line shows at the start of a timed match (once, not all match). */
const MATCH_NOTE_MS = 4000;

function LiveHud({ ex, live, elapsed, limitMs, stage, recording, practice, onPause, onResume, onFinish, opponent, race }: {
  ex: referee.Exercise;
  live: referee.Live | null;
  elapsed: number;
  /** Battle: count down to this, and hide Pause / Finish. */
  limitMs: number | null;
  stage: Stage;
  recording: boolean;
  /** Practice vs BOT: nothing is sent. */
  practice: boolean;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  opponent?: React.ReactNode;
  /** Practice vs BOT: the race bars, shown at the top. */
  race?: React.ReactNode;
}) {
  const hold = ex.kind === 'hold';
  const big = hold ? formatSeconds((live?.valid ?? 0) * ex.secondsPerRep) : String(live?.valid ?? 0);
  const banner = live?.banner;
  const top = race ? 150 : 72; // messages sit under the race bars
  const countdown = limitMs && stage === 'live' ? finalCountdown(elapsed, limitMs / 1000) : null;
  return (
    <>
      {race && <View style={{ position: 'absolute', top: 64, left: space.md, right: space.md }}>{race}</View>}
      {countdown !== null && (
        <View pointerEvents="none" accessible accessibilityLiveRegion="assertive" accessibilityLabel={`${countdown} seconds left`}
          style={{ position: 'absolute', top: '34%', left: 0, right: 0, alignItems: 'center' }}>
          <Text style={[type.number, { fontSize: 96, color: color.camText, textShadowColor: '#000', textShadowRadius: 8 }]}>{countdown}</Text>
        </View>
      )}
      {live?.countingPaused && <PausedChip top={top} />}
      <SideHint text={live?.sideHint ?? null} top={live?.countingPaused ? top + 44 : top} />
      {banner && (
        <View accessibilityLiveRegion="assertive" style={{ position: 'absolute', top, left: space.md, right: space.md,
          backgroundColor: color.redFill, borderRadius: radius.md, padding: space.md }}>
          <Text style={[type.body, { fontFamily: font.bodyBold, color: color.onFill }]}>{banner}</Text>
        </View>
      )}
      <View style={[panel(), { bottom: space.md }]}>
        {opponent}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            <Stat label={hold ? 'Valid hold' : 'Valid reps'} value={big} big huge={!!race} />
            {!hold && <PlusOne count={live?.valid ?? 0} />}
          </View>
          <Stat label="Form" value={live?.formPct === null || !live ? '—' : `${live.formPct}%`} />
          <Stat label={limitMs ? 'Time left' : 'Time'}
            value={formatSeconds(limitMs ? Math.max(0, Math.ceil((limitMs - elapsed) / 1000)) : Math.floor(elapsed / 1000))} />
        </View>
        {live?.lastRep && !hold && <RepLine rep={live.lastRep} />}
        {recording && <Text style={[type.small, { color: color.accent }]}>● Recording landmarks (dev)</Text>}
        {limitMs ? (
          stage === 'saving' ? <Text style={type.small} accessibilityLiveRegion="polite">{practice ? 'Time!' : 'Time! Sending your reps…'}</Text>
          : elapsed < MATCH_NOTE_MS ? <Text style={type.small}>{practice ? 'Practice match: it ends when the time is up.' : 'Battle set: it ends when the time is up.'}</Text>
          : null
        ) : (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button style={{ flex: 1 }} variant="secondary" label={stage === 'paused' ? 'Resume' : 'Pause'} onPress={stage === 'paused' ? onResume : onPause} />
            <Button style={{ flex: 1 }} label={stage === 'saving' ? 'Saving…' : 'Finish set'} onPress={stage === 'saving' ? undefined : onFinish} />
          </View>
        )}
      </View>
    </>
  );
}

/** How long the last rep's line stands out (bigger, bold) after the rep, so its reason can be read mid-set. */
const REASON_FLASH_MS = 2000;

/**
 * The last rep's result: "Rep 3: not counted · Keep your legs straight: knee push-ups don't count". For ~2 s after
 * the rep it is bigger and bold, then it goes back to the small line (the reason stays in the rep log either way).
 */
function RepLine({ rep }: { rep: referee.RepEvent }) {
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    setFresh(true);
    const t = setTimeout(() => setFresh(false), REASON_FLASH_MS);
    return () => clearTimeout(t);
  }, [rep]);
  const loud = fresh && !rep.valid;
  return (
    <Text style={[loud ? [type.body, { fontFamily: font.bodyBold }] : type.small, { color: rep.valid ? color.mint : color.red }]}
      accessibilityLiveRegion="polite">
      Rep {rep.rep_no}: {rep.valid ? 'counted' : 'not counted'}{rep.reason ? ` · ${rep.reason}` : ''}
    </Text>
  );
}

/** Counting paused (facing the camera): one calm amber chip that stays until counting resumes. Not a red banner. */
function PausedChip({ top }: { top: number }) {
  return (
    <View accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel="Not counting: turn side-on"
      pointerEvents="none" style={{ position: 'absolute', top, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs,
        // Dark pill like the side hint: white text stays readable over any video, in both themes.
        backgroundColor: 'rgba(0,0,0,0.72)', borderColor: color.battleFill, borderWidth: 1.5, borderRadius: radius.pill,
        paddingVertical: space.xs, paddingHorizontal: space.md }}>
      <Ionicons name="walk-outline" size={16} color={color.battleFill} />
      <Text style={[type.small, { color: color.camText, fontFamily: font.bodyBold }]}>Not counting: turn side-on</Text>
    </View>
  );
}

/** The phone delivers under 15 pose results a second (3 s running): a small calm chip, not an error. */
function SlowChip({ top }: { top: number }) {
  return (
    <View accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={referee.SLOW_PHONE_TEXT}
      pointerEvents="none" style={{ position: 'absolute', top, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs,
        maxWidth: '90%', backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: radius.pill, paddingVertical: space.xs, paddingHorizontal: space.md }}>
      <Ionicons name="thermometer-outline" size={16} color={color.camText} />
      <Text style={[type.small, { color: color.camText }]}>{referee.SLOW_PHONE_TEXT}</Text>
    </View>
  );
}

/** A big "+1" that pops up and fades each time a rep is counted (valid reps only). */
function PlusOne({ count }: { count: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  const prev = useRef(count);
  useEffect(() => {
    if (count <= prev.current) { prev.current = count; return; }
    prev.current = count;
    anim.setValue(0);
    const a = Animated.timing(anim, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [count, anim]);
  return (
    <Animated.Text accessibilityElementsHidden importantForAccessibility="no" pointerEvents="none"
      style={[type.number, { position: 'absolute', right: -44, top: 0, fontSize: 36, color: color.mint,
        opacity: anim.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 0] }),
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [10, -30] }) },
          { scale: anim.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.6, 1.2, 1] }) }] }]}>
      +1
    </Animated.Text>
  );
}

/**
 * "Turn sideways so I can see your side": one small calm note that fades out when the referee stops sending it (a few
 * seconds), instead of a red banner for the whole match. Reps are not counted while facing the camera (core session).
 */
function SideHint({ text, top = 72 }: { text: string | null; top?: number }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (text) setShown(text);
    const anim = Animated.timing(opacity, { toValue: text ? 1 : 0, duration: text ? 200 : 700, useNativeDriver: Platform.OS !== 'web' });
    anim.start(({ finished }) => { if (finished && !text) setShown(null); });
    return () => anim.stop();
  }, [text, opacity]);
  if (!shown) return null;
  return (
    <Animated.View accessibilityLiveRegion="polite" pointerEvents="none" style={{ opacity, position: 'absolute', top, alignSelf: 'center',
      maxWidth: '90%', backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: radius.pill, paddingVertical: space.xs, paddingHorizontal: space.md }}>
      <Text style={[type.small, { color: color.camText }]}>{shown}</Text>
    </Animated.View>
  );
}

function Stat({ label, value, big, huge }: { label: string; value: string; big?: boolean; huge?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={type.label}>{label}</Text>
      <Text style={[type.number, big && { fontSize: huge ? 80 : 48, color: color.accent }]}>{value}</Text>
    </View>
  );
}

function IconButton({ name, label, onPress, disabled }: { name: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={{ width: touch, height: touch, borderRadius: touch / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: color.camButton, opacity: disabled ? 0.35 : 1 }}>
      <Ionicons name={name} size={22} color={color.camText} />
    </Pressable>
  );
}

function DevToggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={() => set(!on)}
      hitSlop={8} style={{ minHeight: 32, paddingHorizontal: space.md, borderRadius: 16, justifyContent: 'center',
        borderWidth: 1, borderColor: on ? color.accent : glass.border }}>
      <Text style={[type.small, { color: on ? color.accent : color.muted }]}>DEV · {label}{on ? ' ON' : ''}</Text>
    </Pressable>
  );
}

/** A panel over the camera. A function: it reads the live (theme) colours. */
const panel = () => ({
  position: 'absolute' as const, left: space.md, right: space.md,
  backgroundColor: color.scrim, borderColor: glass.border, borderWidth: 1, borderRadius: radius.lg,
  padding: space.lg, gap: space.md,
});
