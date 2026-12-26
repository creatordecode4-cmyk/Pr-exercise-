// AI Referee: setup check -> live set -> upload -> summary.
// Practice vs BOT (?bot=1): the same camera referee, but nothing goes to the server (no session, no upload, no XP,
// no rank); the bot's score comes from its schedule, fixed before the match (lib/arena).
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BOT_CAMERA_COPY, BOT_PRACTICE_NOTE, autoStartDue, finalCountdown, canPlayWithoutCamera, countdownLeft, formatSeconds, isBetaMatchExercise, isFrontViewSet, matchFlags, playerScore, prestartMode, referee, startButton, type PrestartMode, type StartButton } from '@pr/core';
import { ApproximateButton, MatchSpot } from '../../components/MatchCheck';
// Camera + pose model load only when a set starts, not at app start (keeps launch light).
const PoseSource = lazy(() => import('../../pose/PoseSource').then((m) => ({ default: m.PoseSource })));
import type { PoseSourceHandle, SourceInfo } from '../../pose/types';
import { SkeletonLayer, type SkeletonHandle } from '../../components/Skeleton';
import { BodyOutline } from '../../components/BodyOutline';
import { CameraCard, CardButton, type CardFold } from '../../components/CameraCard';
import { Button } from '../../components/Button';
import { CameraError } from '../../components/CameraError';
import { usePhoneMotion } from '../../lib/motion';
import { useCameraPrompt, useVoiceOn } from '../../lib/voice';
import { finishSet, rememberSet, setLastSet, startBattleSet } from '../../lib/sets';
import { getBotMatch, setBotMatch, setBotResult, type BotMatch } from '../../lib/arena';
import { BotName, RaceBars } from '../../components/BotPanels';
import { SetupChecks } from '../../components/SetupChecks';
import { FrontDrawing, SideOnDrawing } from '../../components/SideOnDrawing';
import { PositionPanel } from '../../components/PositionPanel';
import { PushupGuide, usePushupGuide } from '../../components/PushupGuide';
import { useAuth } from '../../lib/auth';
import { useLiveBattle } from '../../lib/live';
import { LiveLobby, LiveCountdown, LiveOpponent } from '../../components/LivePanels';
import { saveRecording } from '../../lib/recording';
import { poseModel, rememberCountReport } from '../../lib/countReport';
import { color, font, glass, radius, space, touch, type } from '../../theme';
import { markSetStarted, useCameraConsent } from '../../lib/safety';
import { SafetyNote } from '../../components/SafetyNote';
import { FirstSetConsent } from '../../components/FirstSetConsent';

// 'ready' = live battle: pressed Ready, waiting for the server's start time.
// 'position' = a match: "Get in position": side-on seen ~1 s, then 3-2-1, BEFORE the match clock and the BOT start.
type Stage = 'setup' | 'position' | 'starting' | 'ready' | 'live' | 'paused' | 'saving';
// Drawing costs the phone too. The skeleton is its own layer (~30 a second, 10 when the phone is slow or hot); the rest of
// the screen redraws ~10 times a second, plus at once for every rep. The referee gets every frame either way.
const SKELETON_EVERY_MS = 33;
const SKELETON_SLOW_MS = 100;
const HUD_EVERY_MS = 100;
// Push-ups vs a BOT (front view) run on less work, so a budget phone keeps up: the counter needs about 10 results a second
// (front-count.test.ts), and every redraw takes time from the pose model. Ranked and live matches keep the numbers above.
const FRONT = { SKELETON_MS: 66, HUD_MS: 200, GATE_MS: 200, SET_FPS: 24 } as const;

export default function Referee() {
  const { exercise: id, battle, seconds, live, bot: botParam } = useLocalSearchParams<{ exercise: string; battle?: string; seconds?: string; live?: string; bot?: string }>();
  const ex = referee.EXERCISES[id ?? ''];
  const bot = botParam === '1' ? getBotMatch() : null;
  const consent = useCameraConsent();
  // Battle mode: a fixed time limit set by the battle (the server re-checks it). No pause, no early finish.
  const limit = Number(seconds);
  const match = battle && limit > 0 ? { id: battle, ms: limit * 1000, live: live === '1' } : null;
  // The camera is only for matches. Anything else (an old link) goes to Train, before any camera or consent screen.
  if (botParam !== '1' && !match) return <Redirect href="/train" />;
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
  return <RefereeFor ex={ex} battle={match} />;
}

function RefereeFor({ ex, battle, bot = null }: { ex: referee.Exercise; battle: { id: string; ms: number; live: boolean } | null; bot?: BotMatch | null }) {
  // Battle or practice match: a fixed time limit, no pause, no early finish.
  // Push-ups vs a BOT are filmed and counted from the front (selfie camera). Ranked and live matches stay side-on.
  const front = isFrontViewSet({ bot: bot !== null, exerciseId: ex.id });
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
  const skeleton = useRef<SkeletonHandle>(null);
  const [checks, setChecks] = useState<referee.SetupCheck[] | null>(null);
  const [live, setLive] = useState<referee.Live | referee.FrontLive | null>(null);
  // Front view: exactly what is missing before a rep can count (null = nothing).
  const [need, setNeed] = useState<referee.FrontNeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  // Too slow for 3 s, and why (hot, battery saver, slow phone). Resting because nobody is there is not slow. No rule changes.
  const [slow, setSlow] = useState<referee.SlowCause | null>(null);
  const slowState = useRef(referee.NOT_SLOW);
  const slowInSet = useRef<referee.SlowCause | null>(null);
  const [record, setRecord] = useState(false);
  const [nativeOverlay, setNativeOverlay] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const phoneMotion = usePhoneMotion(stage === 'setup' || stage === 'position');
  const motion = useRef(phoneMotion);
  motion.current = phoneMotion;

  const setupFrames = useRef<referee.Frame[]>([]);
  const session = useRef<Pick<ReturnType<typeof referee.createSession>, 'push' | 'live' | 'finish'> | null>(null);
  const sessionId = useRef<string | null>(null);
  const recorded = useRef<referee.Frame[]>([]);
  const lastDraw = useRef(0);
  const lastHud = useRef(0);
  const lastCheck = useRef(0);
  const lastRep = useRef<referee.RepEvent | null>(null);
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const clock = useRef({ runMs: 0, since: 0 });
  const finishRef = useRef<() => void>(() => undefined);
  // No pose for 500 ms: the old skeleton is cleared and "Can't see you" shows.
  const [lost, setLost] = useState(false);
  const lastPoseAt = useRef(0);
  // Practice vs BOT: the checks are advice only; once all pass it goes on to "Get in position" by itself.
  const mode: PrestartMode = prestartMode({ bot, battle });
  // Match: the player skipped the camera check ("approximate count"). Sent as a flag: the server marks the battle
  // for review (no XP until a reviewer clears it).
  const approx = useRef(false);
  // Get in position (matches): the clock, the BOT schedule and (ranked) the server set start only when this is done.
  const [posGate, setPosGate] = useState<referee.PositionGate | null>(null);
  const afterPosition = useRef<() => void>(() => undefined);
  const infoRef = useRef<SourceInfo | null>(null);
  infoRef.current = info;
  // First push-up set on this phone: a one-time "how to film it" card (remembered on the phone).
  const guide = usePushupGuide(ex.id, front);
  const voice = useVoiceOn();
  // The card folds to one line (all the cards before the set share this); an error opens it again.
  const [folded, setFolded] = useState(false);
  const fold: CardFold = { folded, toggle: () => setFolded(!folded) };
  useEffect(() => { if (error) setFolded(false); }, [error]);

  // Live set timer (excludes pauses) and fps readout. A battle set ends itself when time is up.
  useEffect(() => {
    const t = setInterval(() => {
      const c = clock.current;
      if (stageRef.current === 'live') {
        const ms = c.runMs + (Date.now() - c.since);
        setElapsed(ms);
        if (limitMs && ms >= limitMs) finishRef.current();
      }
      const speed = cam.current?.speed() ?? null;
      setFps(speed && Math.round(speed.fps));
      slowState.current = referee.stepSlow(slowState.current, speed, Date.now());
      const shown = slowState.current.shown;
      if (shown && stageRef.current === 'live') slowInSet.current = shown;
      setSlow(shown);
    }, limitMs ? 200 : 500);
    return () => clearInterval(t);
  }, [limitMs]);

  const onFrame = useCallback((f: referee.Frame) => {
    const s = stageRef.current;
    const now = Date.now();
    if (referee.hasPose(f)) { lastPoseAt.current = now; setLost(false); }
    if ((s === 'setup' || s === 'position') && info) {
      const w = setupFrames.current;
      w.push(f);
      while (w.length && f.t - w[0].t > referee.MATCH_SETUP.WINDOW_MS) w.shift();
      if (now - lastCheck.current > 200) {
        lastCheck.current = now;
        // Faster, gentler pre-start thresholds (about 0.5 s hold). The referee's own rep checks are unchanged.
        if (front) setNeed(referee.frontNeed(w, info.aspect));
        setChecks(front ? referee.checkFrontSetup(w, { aspect: info.aspect, phoneMotion: motion.current }) : referee.checkSetup(ex, w, { aspect: info.aspect, phoneMotion: motion.current, tuning: referee.MATCH_SETUP }));
      }
    } else if (s === 'live' && session.current) {
      const l = session.current.push(f);
      if (record) recorded.current.push(f);
      if (now - lastHud.current > (front ? FRONT.HUD_MS : HUD_EVERY_MS) || l.lastRep !== lastRep.current) { lastHud.current = now; setLive(l); } // never miss a rep result
      if (battle?.live && l.lastRep && l.lastRep !== lastRep.current && sessionId.current) lv.sendRep(sessionId.current, l.lastRep);
      lastRep.current = l.lastRep;
    }
    if (now - lastDraw.current > (slowState.current.shown ? SKELETON_SLOW_MS : front ? FRONT.SKELETON_MS : SKELETON_EVERY_MS)) {
      lastDraw.current = now;
      skeleton.current?.draw(f, s === 'live' && session.current ? session.current.live.badParts : []);
    }
  }, [ex, front, info, record, battle?.live, lv.sendRep]);

  // Watch for the pose stream going quiet while the camera should be detecting.
  const detecting = stage !== 'saving' && stage !== 'paused';
  useEffect(() => {
    setLost(false);
    if (!info || !detecting) { skeleton.current?.draw(null, []); return; }
    lastPoseAt.current = Date.now();
    const t = setInterval(() => {
      if (!referee.poseLost(lastPoseAt.current, Date.now())) return;
      setLost(true);
      skeleton.current?.draw(null, []);
      // Old frames must not keep the checks or the side-on reading green.
      setupFrames.current = [];
      setChecks(null);
    }, 100);
    return () => clearInterval(t);
  }, [info, detecting]);

  const ready = checks !== null && referee.setupPassed(checks);

  const start = async (approximate = false) => {
    markSetStarted();
    // Practice may tap Start before the camera is up: "Get in position" waits for it (never a dead button).
    if (!info && mode === 'required') return;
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
    if (!battle) return; // no solo camera sets
    setStage('starting');
    try {
      sessionId.current = await startBattleSet(battle.id);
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
  // The get-in-position phase: side-on seen ~1 s, then 3-2-1. "Start anyway" only after 20 s; no auto-start.
  // Live battles skip this 3-2-1: the server's synced one follows Ready.
  const stepGate = (anyway = false) => setPosGate((g) => g && referee.stepPositionGate(g, Date.now(),
    front ? referee.frontReady(setupFrames.current, infoRef.current?.aspect ?? 1) : referee.sideOnSeen(setupFrames.current),
    { anyway, countdownMs: battle?.live ? 0 : undefined }));
  useEffect(() => {
    if (stage !== 'position') return;
    const t = setInterval(() => stepGate(), front ? FRONT.GATE_MS : 100);
    return () => clearInterval(t);
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (stage !== 'position' || !posGate?.done) return;
    setPosGate(null);
    afterPosition.current();
  }, [stage, posGate?.done]);
  const begin = (i: SourceInfo) => {
    session.current = front ? referee.createFrontSession(i.aspect) : referee.createSession(ex, i.aspect);
    recorded.current = [];
    cam.current?.resetFps(); // this set's own camera speed, for the "Wrong count?" report
    slowInSet.current = null;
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
  useEffect(() => {
    if (stage === 'setup' && info && !guide.open && autoStartDue({ mode, ready })) void start(false);
  }, [mode, ready, stage, info, guide.open]); // eslint-disable-line react-hooks/exhaustive-deps

  const livePhase = lv.phase.phase;
  useEffect(() => {
    if (!battle?.live || !info || stageRef.current !== 'ready' || livePhase !== 'live' || lv.phase.phase !== 'live') return;
    session.current = referee.createSession(ex, info.aspect);
    recorded.current = [];
    cam.current?.resetFps();
    slowInSet.current = null;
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
      exerciseId: ex.id, mode: bot ? 'bot' : battle ? 'battle' : 'solo', fps: { avg: camFps.avg, min: camFps.min }, slow: slowInSet.current,
      reps: result.reps, pausedMs: result.pausedMs });
    void rememberSet(ex.id, valid, ex.kind === 'hold' ? valid * ex.secondsPerRep : 0); // on this phone only (bot target)
    if (bot) {
      // Practice vs BOT: nothing is uploaded, no XP, no rank. The bot's final score is its whole fixed schedule.
      setBotResult({ match: bot, you: playerScore(ex.id, valid), bot: bot.schedule.length,
        why: ex.kind === 'reps' ? referee.whyBreakdown(result.reps, result.pausedMs, front) : null });
      setBotMatch(null);
      router.replace('/arena-result');
      return;
    }
    if (!battle) return; // no solo camera sets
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
      flags: matchFlags(result.flags, approx.current || result.approximate === true),
      battleId: battle.id, live: battle.live });
    setLastSet({ ...base, upload });
    router.replace(`/battle-result/${battle.id}`);
  };
  finishRef.current = finish;

  const isLive = stage === 'live' || stage === 'paused';
  const counting = stage === 'position' && posGate?.countFrom != null;
  // Setup only looks where you stand: half the pose work keeps the phone cool. Full speed again from the 3-2-1 on, so
  // the referee gets every frame it got before.
  const easy = stage === 'setup' || (stage === 'position' && !counting);
  const floor = referee.onFloor(ex.id);
  const btn = startButton(mode, ready, stage === 'starting');
  // During a front-view set you look at the floor, so what is missing is also said out loud.
  const missing = front && stage === 'live' && live && 'missing' in live ? live.missing : null;
  const prompt = useCameraPrompt((missing || (front && stage === 'live' && lost)) && !camFail ? { stage: 'live', front, need: missing, floor, lost, checks, sideOn: null, readyText: '' } : !camFail && info && (easy || counting) && !(stage === 'setup' && guide.open)
    ? { stage: stage === 'position' ? 'position' : 'setup', front, need, floor, lost, checks, sideOn: posGate?.sideOn ?? null,
        readyText: battle?.live ? 'Good. Tap Ready' : mode === 'advice' ? 'Good' : 'Good. Tap Start' }
    : null, voice.on) ?? (info ? null : STARTING);
  const outlineGood = stage === 'position' ? posGate?.sideOn === true && referee.legsInView(checks) === true : ready;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }} edges={['top', 'bottom']}>
      <View style={{ flex: 1 }} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        <Suspense fallback={<View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={color.accent} accessibilityLabel="Starting the camera" /></View>}>
        <PoseSource
          key={camKey}
          ref={cam}
          style={{ flex: 1 }}
          detecting={detecting}
          onFrame={onFrame}
          onInfo={setInfo}
          onFatal={setCamFail}
          targetFps={easy ? referee.SETUP_FPS : front ? FRONT.SET_FPS : undefined}
          light={front}
          nativeOverlay={nativeOverlay}
        >
          {info && easy && !guide.open && <BodyOutline floor={floor} front={front} good={outlineGood} />}
          {info && <SkeletonLayer ref={skeleton} aspect={info.aspect} mirrored={info.mirrored} width={size.w} height={size.h} />}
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
            {front && <Text style={[type.small, { color: color.camText, textShadowColor: '#000', textShadowRadius: 4 }]}>Beta: counted from the front</Text>}
            {(battle || bot) && isBetaMatchExercise(ex.id) && <Text style={[type.small, { color: color.camText, textShadowColor: '#000', textShadowRadius: 4 }]}>Beta match: the camera count is less sure</Text>}
          </View>
          {__DEV__ && <Text style={[type.small, { color: color.camText }]} accessibilityLabel={`Frames per second ${fps ?? 'unknown'}`}>{fps === null ? '— fps' : `${fps} fps`}</Text>}
          {!isLive && stage !== 'saving' && <IconButton name={voice.on === false ? 'volume-mute-outline' : 'volume-high-outline'}
            label={voice.on === false ? 'Turn voice on' : 'Turn voice off'} onPress={voice.toggle} />}
          <IconButton name="camera-reverse-outline" label="Switch camera" onPress={() => cam.current?.flip()} disabled={isLive} />
        </View>

        {detecting && (lost || slow) && <CameraChip lost={lost} slow={slow} top={isLive ? (bot ? 150 : 72) + 136 /* under the live messages */ : 72} />}
        {battle?.live && stage === 'ready' && lv.phase.phase === 'countdown' && <LiveCountdown n={lv.phase.n} />}
        {battle?.live && stage !== 'position' && (stage === 'setup' || stage === 'starting' || stage === 'ready')
          ? <LiveLobby lv={lv} me={auth?.user.id ?? ''} checks={checks} setupOk={ready} stage={stage} error={error} onReady={() => getReady(false)}
              onApproximate={() => getReady(true)} spot={<MatchSpot id={ex.id} />} camera={ex.camera} prompt={prompt} fold={fold} />
          : stage === 'position'
          ? <PositionPanel prompt={prompt} fold={fold} front={front} sideOn={posGate?.sideOn ?? null} legs={referee.legsInView(checks)}
              countLeft={posGate?.countFrom != null && !battle?.live ? countdownLeft(posGate.countFrom, Date.now()) : null}
              onAnyway={posGate && referee.canStartAnyway(posGate, Date.now()) ? () => stepGate(true) : null} />
          : stage === 'setup' && guide.open
          ? <PushupGuide onDone={guide.done} fold={fold} front={front} />
          : stage === 'setup' || stage === 'starting'
          ? <SetupPanel ex={ex} front={front} battleSeconds={limitMs ? limitMs / 1000 : null} bot={bot} checks={checks} ready={ready} starting={stage === 'starting'} error={error}
              mode={mode} btn={btn} prompt={prompt} fold={fold} fps={fps} engine={() => cam.current?.engine() ?? Promise.resolve(null)} onStart={() => void start(false)}
              onApproximate={battle ? () => start(true) : null}
              dev={__DEV__ ? { record, setRecord, nativeOverlay, setNativeOverlay } : null} />
          : <LiveHud ex={ex} front={front} live={live} elapsed={elapsed} limitMs={limitMs} stage={stage} recording={record} practice={!!bot}
              onPause={pause} onResume={resume} onFinish={finish}
              race={bot ? <RaceBars m={bot} elapsed={elapsed} you={playerScore(ex.id, live?.valid ?? 0)} /> : null}
              opponent={battle?.live ? <LiveOpponent lv={lv} me={auth?.user.id ?? ''} mine={live} /> : null} />}
        </>}
      </View>
    </SafeAreaView>
  );
}

const STARTING: referee.CameraPrompt = { id: 'wait', text: 'Starting the camera…', say: null };

function SetupPanel({ ex, front, battleSeconds, bot, checks, ready, starting, error, mode, btn, prompt, fold, fps, engine, onStart, onApproximate, dev }: {
  btn: StartButton; prompt: referee.CameraPrompt | null; fold: CardFold;
  /** Pose runs per second now (shown in the setup tips). */
  fps: number | null;
  /** Where the pose model runs and how long one picture takes (setup tips). */
  engine: () => Promise<string | null>;
  ex: referee.Exercise;
  /** Push-ups vs a BOT: filmed from the front. */
  front: boolean;
  battleSeconds: number | null;
  /** Practice vs BOT: who you play (with the BOT badge). */
  bot: BotMatch | null;
  checks: referee.SetupCheck[] | null;
  ready: boolean;
  starting: boolean;
  error: string | null;
  /** advice: practice vs BOT, Start always on; required: battles. */
  mode: PrestartMode;
  onStart: () => void;
  /** Battle only: start without a passed camera check (approximate, flagged). */
  onApproximate: (() => void) | null;
  dev: { record: boolean; setRecord: (v: boolean) => void; nativeOverlay: boolean; setNativeOverlay: (v: boolean) => void } | null;
}) {
  // One instruction and Start; the rest scrolls inside the card (never over 30% of the screen).
  const [tips, setTips] = useState(false);
  const [runs, setRuns] = useState<string | null>(null);
  const toggleTips = () => { setTips(!tips); if (!tips) engine().then(setRuns, () => setRuns(null)); };
  return (
    <CameraCard prompt={prompt} title="Starting the set…" fold={fold} footerWhenFolded={btn.enabled}
      footer={
        <View style={{ flexDirection: 'row' }}>
          <CardButton label={btn.label} a11yLabel={btn.label === 'Start' ? 'Start set' : btn.label}
            hint={battleSeconds ? 'Next: get in position. The clock starts after that' : undefined} onPress={btn.enabled ? onStart : undefined} />
        </View>
      }>
      {error && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{error}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Text style={type.label}>{bot ? `Practice · ${battleSeconds} s · vs` : battleSeconds ? `Battle · ${battleSeconds} s` : 'Before you start'}</Text>
        {bot && <BotName name={bot.name} />}
      </View>
      {onApproximate && checks && !ready && <ApproximateButton onPress={onApproximate} disabled={starting} />}
      <SafetyNote compact />
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: tips }} onPress={toggleTips}
        style={{ minHeight: touch, justifyContent: 'center' }}>
        <Text style={[type.small, { color: color.blue }]}>{tips ? 'Hide setup tips' : 'Setup tips'}</Text>
      </Pressable>
      {tips && (
        <View style={{ gap: space.sm }}>
          <SetupChecks checks={checks} advice={mode === 'advice'} />
          {battleSeconds ? <MatchSpot id={ex.id} front={front} copy={bot ? BOT_CAMERA_COPY : undefined} /> : <Text style={type.small}>{ex.camera}</Text>}
          {front ? <FrontDrawing /> : <SideOnDrawing standing={!referee.onFloor(ex.id)} />}
          {bot && <Text style={type.small}>{BOT_PRACTICE_NOTE}</Text>}
          <Text style={type.small}>Camera speed: {fps ?? '?'} fps · pose model {poseModel()}{runs ? `, ${runs}` : ''} (setup asks for {referee.SETUP_FPS}{front ? `, the match for ${FRONT.SET_FPS}` : ', the match runs at full speed'})</Text>
        </View>
      )}
      {dev && (
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <DevToggle label="Record fixture" on={dev.record} set={dev.setRecord} />
          <DevToggle label="Library overlay" on={dev.nativeOverlay} set={dev.setNativeOverlay} />
        </View>
      )}
    </CameraCard>
  );
}

/** How long the "it ends when the time is up" line shows at the start of a timed match (once, not all match). */
const MATCH_NOTE_MS = 4000;

function LiveHud({ ex, front, live, elapsed, limitMs, stage, recording, practice, onPause, onResume, onFinish, opponent, race }: {
  ex: referee.Exercise;
  front: boolean;
  live: referee.Live | referee.FrontLive | null;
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
  const missing = live && 'missing' in live ? live.missing?.text ?? null : null;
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
      {/* One column, so messages never cover each other. */}
      <View pointerEvents="none" style={{ position: 'absolute', top, left: space.md, right: space.md, alignItems: 'center', gap: space.sm }}>
        {live?.countingPaused && <PausedChip text={!front ? 'Not counting: turn side-on' : missing ? 'Not counting' : 'Not counting: face the phone'} />}
        {banner && (
          <View accessibilityLiveRegion="assertive" style={{ alignSelf: 'stretch', backgroundColor: color.redFill, borderRadius: radius.md, padding: space.md }}>
            <Text style={[type.body, { fontFamily: font.bodyBold, color: color.onFill }]}>{banner}</Text>
          </View>
        )}
        {(missing ?? live?.legsHidden) && (
          <View accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={missing ?? live?.legsHidden ?? ''}
            style={{ backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: radius.md, paddingVertical: space.xs, paddingHorizontal: space.md }}>
            <Text style={[front ? [type.body, { fontFamily: font.bodyBold }] : type.small, { color: color.camText, textAlign: 'center' }]}>{missing ?? live?.legsHidden}</Text>
          </View>
        )}
        <SideHint text={live?.sideHint ?? null} />
      </View>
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

/** Counting paused (facing the camera; front view: an arm not seen, or side-on): one calm amber chip that stays until counting resumes. Not a red banner. */
function PausedChip({ text }: { text: string }) {
  return (
    <View accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={text}
      pointerEvents="none" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs,
        // Dark pill like the side hint: white text stays readable over any video, in both themes.
        backgroundColor: 'rgba(0,0,0,0.72)', borderColor: color.battleFill, borderWidth: 1.5, borderRadius: radius.pill,
        paddingVertical: space.xs, paddingHorizontal: space.md }}>
      <Ionicons name="walk-outline" size={16} color={color.battleFill} />
      <Text style={[type.small, { color: color.camText, fontFamily: font.bodyBold }]}>{text}</Text>
    </View>
  );
}

/**
 * One small calm chip about the camera, not an error: "Can't see you" (no pose for 500 ms, the skeleton is cleared), else
 * why the camera is too slow (hot, battery saver, slow phone; 3 s running).
 */
function CameraChip({ lost, slow, top }: { lost: boolean; slow: referee.SlowCause | null; top: number }) {
  const text = lost || !slow ? "Can't see you" : referee.SLOW_TEXT[slow];
  return (
    <View accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={text}
      pointerEvents="none" style={{ position: 'absolute', top, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs,
        maxWidth: '90%', backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: radius.pill, paddingVertical: space.xs, paddingHorizontal: space.md }}>
      <Ionicons name={lost ? 'eye-off-outline' : 'thermometer-outline'} size={16} color={color.camText} />
      <Text style={[type.small, { color: color.camText }, lost && { fontFamily: font.bodyBold }]}>{text}</Text>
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
function SideHint({ text }: { text: string | null }) {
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
    <Animated.View accessibilityLiveRegion="polite" pointerEvents="none" style={{ opacity,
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
