// AI Referee: setup check -> live set -> upload -> summary.
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { formatSeconds, isBetaMatchExercise, matchFlags, referee } from '@pr/core';
import { ApproximateButton, MatchSpot } from '../../components/MatchCheck';
// Camera + pose model load only when a set starts, not at app start (keeps launch light).
const PoseSource = lazy(() => import('../../pose/PoseSource').then((m) => ({ default: m.PoseSource })));
import type { PoseSourceHandle, SourceInfo } from '../../pose/types';
import { Skeleton } from '../../components/Skeleton';
import { Button } from '../../components/Button';
import { usePhoneMotion } from '../../lib/motion';
import { finishSet, setLastSet, startBattleSet, startSession } from '../../lib/sets';
import { useAuth } from '../../lib/auth';
import { useLiveBattle } from '../../lib/live';
import { LiveLobby, LiveCountdown, LiveOpponent } from '../../components/LivePanels';
import { saveRecording } from '../../lib/recording';
import { color, font, glass, radius, space, touch, type } from '../../theme';
import { markSetStarted, useCameraConsent } from '../../lib/safety';
import { SafetyNote } from '../../components/SafetyNote';
import { FirstSetConsent } from '../../components/FirstSetConsent';

// 'ready' = live battle: pressed Ready, waiting for the server's start time.
type Stage = 'setup' | 'starting' | 'ready' | 'live' | 'paused' | 'saving';
const UI_EVERY_MS = 33; // redraw at most ~30 times a second

export default function Referee() {
  const { exercise: id, battle, seconds, live } = useLocalSearchParams<{ exercise: string; battle?: string; seconds?: string; live?: string }>();
  const ex = referee.EXERCISES[id ?? ''];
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
  // Battle mode: a fixed time limit set by the battle (the server re-checks it). No pause, no early finish.
  const limit = battle ? Number(seconds) : NaN;
  return <RefereeFor ex={ex} battle={battle && limit > 0 ? { id: battle, ms: limit * 1000, live: live === '1' } : null} />;
}

function RefereeFor({ ex, battle }: { ex: referee.Exercise; battle: { id: string; ms: number; live: boolean } | null }) {
  const cam = useRef<PoseSourceHandle>(null);
  const { session: auth } = useAuth();
  const lv = useLiveBattle(battle?.live ? battle.id : null, auth?.user.id);
  const [stage, setStage] = useState<Stage>('setup');
  const [info, setInfo] = useState<SourceInfo | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [frame, setFrame] = useState<referee.Frame | null>(null);
  const [checks, setChecks] = useState<referee.SetupCheck[] | null>(null);
  const [live, setLive] = useState<referee.Live | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const [record, setRecord] = useState(false);
  const [nativeOverlay, setNativeOverlay] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const phoneMotion = usePhoneMotion(stage === 'setup');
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
  // Match: the player skipped the camera check ("approximate count"). Sent as a flag: the server marks the battle
  // for review (no XP until a reviewer clears it).
  const approx = useRef(false);

  // Live set timer (excludes pauses) and fps readout. A battle set ends itself when time is up.
  useEffect(() => {
    const t = setInterval(() => {
      const c = clock.current;
      if (stageRef.current === 'live') {
        const ms = c.runMs + (Date.now() - c.since);
        setElapsed(ms);
        if (battle && ms >= battle.ms) finishRef.current();
      }
      setFps(cam.current?.fps() ?? null);
    }, battle ? 200 : 500);
    return () => clearInterval(t);
  }, [battle]);

  const onFrame = useCallback((f: referee.Frame) => {
    const s = stageRef.current;
    const now = Date.now();
    if (s === 'setup' && info) {
      const w = setupFrames.current;
      w.push(f);
      while (w.length && f.t - w[0].t > referee.SETUP.WINDOW_MS) w.shift();
      if (now - lastCheck.current > 250) {
        lastCheck.current = now;
        setChecks(referee.checkSetup(ex, w, { aspect: info.aspect, phoneMotion: motion.current }));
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
    if (!info || !(ready || (battle && approximate))) return;
    approx.current = !ready && approximate;
    setError(null);
    setStage('starting');
    try {
      sessionId.current = battle ? await startBattleSet(battle.id) : await startSession(ex.id);
    } catch (e) {
      setError(`Can't start the set: ${e instanceof Error ? e.message : String(e)}. Check your connection and try again.`);
      setStage('setup');
      return;
    }
    session.current = referee.createSession(ex, info.aspect);
    recorded.current = [];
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
    setStage('starting');
    try {
      sessionId.current = await lv.ready();
      setStage('ready');
    } catch (e) {
      setError(`Can't get ready: ${e instanceof Error ? e.message : String(e)}`);
      setStage('setup');
    }
  };
  const livePhase = lv.phase.phase;
  useEffect(() => {
    if (!battle?.live || !info || stageRef.current !== 'ready' || livePhase !== 'live' || lv.phase.phase !== 'live') return;
    session.current = referee.createSession(ex, info.aspect);
    recorded.current = [];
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
    if (!session.current || !sessionId.current || !info || stageRef.current === 'saving') return;
    stageRef.current = 'saving'; // the timer may call this again before React re-renders
    setStage('saving');
    const result = session.current.finish();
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
      result, sessionId: sessionId.current, recordingSaved };
    setLastSet({ ...base, upload: null });
    const upload = await finishSet({ sessionId: sessionId.current, exerciseId: ex.id, reps: result.reps,
      flags: battle ? matchFlags(result.flags, approx.current) : result.flags,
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
          ref={cam}
          style={{ flex: 1 }}
          detecting={stage !== 'saving' && stage !== 'paused'}
          onFrame={onFrame}
          onInfo={setInfo}
          nativeOverlay={nativeOverlay}
        >
          {info && <Skeleton frame={frame} aspect={info.aspect} mirrored={info.mirrored} width={size.w} height={size.h} bad={bad} />}
        </PoseSource>
        </Suspense>

        {/* Top bar */}
        <View style={{ position: 'absolute', top: space.md, left: space.md, right: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <IconButton name="close" label={battle?.live && stage === 'ready' ? 'Leave the live battle' : 'Leave without saving'} onPress={() => router.back()} disabled={isLive || stage === 'saving'} />
          <View style={{ flex: 1 }}>
            <Text style={[type.h3, { textShadowColor: '#000', textShadowRadius: 4 }]}>{ex.name}</Text>
            {ex.tuning === 'untuned' && <Text style={[type.small, { color: color.accent }]}>Beta: thresholds not tuned yet</Text>}
            {battle && isBetaMatchExercise(ex.id) && <Text style={[type.small, { color: color.accent }]}>Beta match: the camera count is less sure</Text>}
          </View>
          {__DEV__ && <Text style={[type.small, { color: color.text }]} accessibilityLabel={`Frames per second ${fps ?? 'unknown'}`}>{fps === null ? '— fps' : `${Math.round(fps)} fps`}</Text>}
          <IconButton name="camera-reverse-outline" label="Switch camera" onPress={() => cam.current?.flip()} disabled={isLive} />
        </View>

        {battle?.live && stage === 'ready' && lv.phase.phase === 'countdown' && <LiveCountdown n={lv.phase.n} />}
        {battle?.live && (stage === 'setup' || stage === 'starting' || stage === 'ready')
          ? <LiveLobby lv={lv} me={auth?.user.id ?? ''} checks={checks} setupOk={ready} stage={stage} error={error} onReady={() => getReady(false)}
              onApproximate={() => getReady(true)} spot={<MatchSpot id={ex.id} />} camera={ex.camera} />
          : stage === 'setup' || stage === 'starting'
          ? <SetupPanel ex={ex} battleSeconds={battle ? battle.ms / 1000 : null} checks={checks} ready={ready} starting={stage === 'starting'} error={error} onStart={() => start(false)}
              onApproximate={battle ? () => start(true) : null}
              dev={__DEV__ ? { record, setRecord, nativeOverlay, setNativeOverlay } : null} />
          : <LiveHud ex={ex} live={live} elapsed={elapsed} limitMs={battle?.ms ?? null} stage={stage} recording={record}
              onPause={pause} onResume={resume} onFinish={finish}
              opponent={battle?.live ? <LiveOpponent lv={lv} me={auth?.user.id ?? ''} mine={live} /> : null} />}
      </View>
    </SafeAreaView>
  );
}

function SetupPanel({ ex, battleSeconds, checks, ready, starting, error, onStart, onApproximate, dev }: {
  ex: referee.Exercise;
  battleSeconds: number | null;
  checks: referee.SetupCheck[] | null;
  ready: boolean;
  starting: boolean;
  error: string | null;
  onStart: () => void;
  /** Battle only: start without a passed camera check (approximate, flagged). */
  onApproximate: (() => void) | null;
  dev: { record: boolean; setRecord: (v: boolean) => void; nativeOverlay: boolean; setNativeOverlay: (v: boolean) => void } | null;
}) {
  return (
    <View style={[panel, { bottom: space.md }]}>
      <Text style={type.label}>{battleSeconds ? `Battle · ${battleSeconds} s · starts the clock` : 'Before you start'}</Text>
      {battleSeconds ? <MatchSpot id={ex.id} /> : <Text style={type.small}>{ex.camera}</Text>}
      <SafetyNote />
      <View style={{ gap: space.xs }} accessibilityRole="list">
        {(checks ?? []).map((c) => (
          <View key={c.id} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }} accessible accessibilityLabel={`${c.label}: ${c.ok ? 'OK' : c.fix}`}>
            <Ionicons name={c.ok ? 'checkmark-circle' : 'close-circle'} size={18} color={c.ok ? color.mint : color.red} />
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { fontFamily: font.bodyBold }]}>{c.label}</Text>
              {!c.ok && <Text style={type.small}>{c.fix}</Text>}
            </View>
          </View>
        ))}
        {!checks && <Text style={type.small}>Starting the camera…</Text>}
      </View>
      {error && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start set"
        accessibilityState={{ disabled: !ready || starting }}
        disabled={!ready || starting}
        onPress={onStart}
        style={{ minHeight: touch + 8, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
          backgroundColor: ready ? color.accent : 'rgba(255,255,255,0.08)' }}
      >
        <Text style={{ fontFamily: font.bodyBold, fontSize: 15, color: ready ? color.onAccent : color.muted }}>
          {starting ? 'Starting…' : ready ? 'Start' : 'Fix the checks above to start'}
        </Text>
      </Pressable>
      {onApproximate && checks && !ready && <ApproximateButton onPress={onApproximate} disabled={starting} />}
      {dev && (
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <DevToggle label="Record fixture" on={dev.record} set={dev.setRecord} />
          <DevToggle label="Library overlay" on={dev.nativeOverlay} set={dev.setNativeOverlay} />
        </View>
      )}
    </View>
  );
}

function LiveHud({ ex, live, elapsed, limitMs, stage, recording, onPause, onResume, onFinish, opponent }: {
  ex: referee.Exercise;
  live: referee.Live | null;
  elapsed: number;
  /** Battle: count down to this, and hide Pause / Finish. */
  limitMs: number | null;
  stage: Stage;
  recording: boolean;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  opponent?: React.ReactNode;
}) {
  const hold = ex.kind === 'hold';
  const big = hold ? formatSeconds((live?.valid ?? 0) * ex.secondsPerRep) : String(live?.valid ?? 0);
  const banner = live?.banner;
  return (
    <>
      {banner && (
        <View accessibilityLiveRegion="assertive" style={{ position: 'absolute', top: 72, left: space.md, right: space.md,
          backgroundColor: 'rgba(255,84,112,0.92)', borderRadius: radius.md, padding: space.md }}>
          <Text style={[type.body, { fontFamily: font.bodyBold, color: '#fff' }]}>{banner}</Text>
        </View>
      )}
      <View style={[panel, { bottom: space.md }]}>
        {opponent}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <Stat label={hold ? 'Valid hold' : 'Valid reps'} value={big} big />
          <Stat label="Form" value={live?.formPct === null || !live ? '—' : `${live.formPct}%`} />
          <Stat label={limitMs ? 'Time left' : 'Time'}
            value={formatSeconds(limitMs ? Math.max(0, Math.ceil((limitMs - elapsed) / 1000)) : Math.floor(elapsed / 1000))} />
        </View>
        {live?.lastRep && !hold && (
          <Text style={[type.small, { color: live.lastRep.valid ? color.mint : color.red }]} accessibilityLiveRegion="polite">
            Rep {live.lastRep.rep_no}: {live.lastRep.valid ? 'counted' : 'not counted'}{live.lastRep.reason ? ` · ${live.lastRep.reason}` : ''}
          </Text>
        )}
        {recording && <Text style={[type.small, { color: color.accent }]}>● Recording landmarks (dev)</Text>}
        {limitMs ? (
          <Text style={type.small} accessibilityLiveRegion="polite">{stage === 'saving' ? 'Time! Sending your reps…' : 'Battle set: it ends when the time is up.'}</Text>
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

function Stat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={type.label}>{label}</Text>
      <Text style={[type.number, big && { fontSize: 48, color: color.accent }]}>{value}</Text>
    </View>
  );
}

function IconButton({ name, label, onPress, disabled }: { name: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={{ width: touch, height: touch, borderRadius: touch / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.45)', opacity: disabled ? 0.35 : 1 }}>
      <Ionicons name={name} size={22} color={color.text} />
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

const panel = {
  position: 'absolute' as const, left: space.md, right: space.md,
  backgroundColor: 'rgba(7,11,22,0.86)', borderColor: glass.border, borderWidth: 1, borderRadius: radius.lg,
  padding: space.lg, gap: space.md,
};
