'use client';
// Camera referee in the browser. The camera starts only when the user taps Start (the browser asks permission
// the first time). This device's own camera only. Frames go to the pose model in this tab and nowhere else;
// only rep results (count, valid, reason, form score, angles) are uploaded, and only for sets that can be saved.
// Counting and form rules are the shared referee (packages/core/referee), the same code as the phone app.
// Flow: setup guide (where to put the phone) -> Start -> counting starts by itself once the body parts the rep is
// measured on are clearly seen for about a second (3-2-1) -> counting. The other setup checks (side-on, landscape,
// distance, light, steadiness) are amber tips only: they never stop counting. Push-ups are judged from any camera
// angle (3D world landmarks), facing the camera included. Every rep that doesn't count says why until the next rep.
import { canSaveCameraSet, parseManualAmount, referee, UNDER_18_NOTE, type CatalogExercise } from '@pr/core';
import { saveCameraSet, startCameraSet } from '@pr/data';
import { useEffect, useRef, useState } from 'react';
import { db, friendly } from '../../lib/db';
import { loadPose, type Pose, type PoseStats } from '../../lib/pose/landmarker';
import { partQuality, qualityMessage, withoutLowerBody, type PartId, type PartQuality } from '../../lib/pose/quality';
import { saveTestFrame, TEST_FRAMES, TEST_FRAME_GAP_MS } from '../../lib/pose/testFrames';
import { bodyLength, fitProject, type Pt } from '../../lib/pose/stick';
import { frameTime, splitGhost } from '../../lib/pose/overlayFrame';
import { probeCamera, probeText } from '../../lib/pose/cameraProbe';
import { coachUi } from '../../lib/referee/coachLine';
import { drawLabels, drawStick } from '../../lib/pose/stickDraw';
import { cameraError } from '../../lib/pose/names';
import { createAudio, type Audio } from '../../lib/referee/audio';
import { createCountGate, gateParts, HOLD_REASON, setupTips } from '../../lib/referee/gate';
import { AUTO_GUIDE_MS, BACK_LOW_TIP, cantCount, guideKind } from '../../lib/referee/placement';
import { cameraPitch, tiltWithoutAsking } from '../../lib/pose/tilt';
import { calmBanners, pickMessage } from '../../lib/referee/message';
import { VARIANTS, type PushupVariant } from '../../lib/referee/variant';
import { createLandmarkRecorder, downloadText, landmarkFile, landmarkFileName, type LightLog } from '../../lib/pose/landmarkFile';
import {
  addPending, countdownLeft, loadAudioPrefs, loadBarSide, removePending, repCue, repHeadline, repLine, repSubline, saveAudioPrefs, saveBarSide, shortCue,
  type AudioPrefs, type BarSide, type PendingSet,
} from '../../lib/referee/feedback';
import { enterFullscreen, exitFullscreen } from '../../lib/referee/fullscreen';
import { PlacementDialog, PlacementHelp } from './PlacementGuide';
import { SetupGuide, usePortrait } from './SetupGuide';

/** idle -> starting (camera + model) -> setup (waiting for the arms/legs to be seen, then 3-2-1) -> live (counting) -> done. */
type Stage = 'idle' | 'starting' | 'setup' | 'live' | 'done' | 'error';
type Save = { state: 'saving' } | { state: 'saved'; xp: number | null; capped: boolean } | { state: 'failed'; error: string } | { state: 'practice'; why: string };
/** Setup checks look at this much recent camera time (plus a little slack for frame timing). */
const SETUP_BUFFER_MS = referee.SETUP.WINDOW_MS * 1.2;
/** The tip about objects in the picture shows this long, once per set (core: after TIP_AFTER lost / not-a-person episodes). */
const OBJECTS_TIP_MS = 8000;
const orientationApi = () => (typeof screen !== 'undefined' ? screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> } : undefined);
const LEVEL_TEXT: Record<referee.FormLevel, string> = { good: 'Good form', warn: 'Check form', bad: 'Fix form' };
const VIEW_TEXT: Record<referee.BodyView | 'unsure', string> = { front: 'Front view', side: 'Side view', back: 'Back view', unsure: 'View: unsure' };
/** Lower body joints: never drawn as ghosts when no knee is seen (close / upper-body view: they would be invented). */
const BELOW_WAIST = /(hip|knee|ankle|heel|foot_index)$/;
/** Seen from behind by a phone low and tilted up (pitch from the sensor, else the body). */
const BACK_LOW_TEXT = 'Back view, low camera';
const BACK_LOW_TIP_MS = 6000;
/** Any-angle judging (3D world landmarks) for every exercise that supports it (push-ups and most variants). */
// support: loose clothes and support cheats (packages/core/referee/support). Opt-in: the phone app keeps the old rules.
const JUDGE: referee.JudgeOptions = referee.APP_JUDGE;
/** The build's commit, for the landmark file (Vercel sets it at build time; not a secret). 'dev' elsewhere. */
const BUILD_COMMIT = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? 'dev';

export function practiceReason(ex: CatalogExercise): string | null {
  if (canSaveCameraSet(ex)) return null;
  if (ex.camera === 'basic') return 'Best-effort camera: this is a practice set and is not saved. Reps are counted as a guide, not verified.';
  return 'Practice set: this exercise can’t be saved yet (it isn’t in the database). Reps are counted and checked on this device only.';
}

/** Push-up variant chooser: the current choice and how to switch (the page swaps the exercise). */
export type VariantChoice = { value: PushupVariant; onChange: (v: PushupVariant) => void };

export function CameraReferee({ ex, rule, minor, variant }: { ex: CatalogExercise; rule: referee.Exercise; minor: boolean; variant?: VariantChoice }) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const barFill = useRef<HTMLDivElement>(null);
  const barBox = useRef<HTMLDivElement>(null);
  const avatarCanvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<{ stream: MediaStream; pose: Pose | null; stop: boolean; wake: WakeLockSentinel | null } | null>(null);
  const finishRef = useRef<() => void>(() => {});
  // Shell renders this only on the client, after sign-in, so localStorage is there on the first render.
  const [prefs, setPrefs] = useState<AudioPrefs>(() => loadAudioPrefs(localStorage));
  const prefsRef = useRef(prefs);
  const audio = useRef<Audio | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const facingRef = useRef(facing);
  // Optional phone tilt (motion sensor) as the camera pitch, pull-ups / dips only. Never asks for permission (iOS):
  // without it the referee estimates the pitch from the body. Shown and logged only, it never decides a rep.
  const sensorPitch = useRef<number | null>(null);
  // "Back view, low camera" tip: shown once per set, for BACK_LOW_TIP_MS from when it is first seen.
  const [backLowTip, setBackLowTip] = useState(false);
  const backLowSeen = useRef(false);
  const [barSide, setBarSide] = useState<BarSide>(() => loadBarSide(localStorage));
  const [targetRaw, setTargetRaw] = useState('');
  const [target, setTarget] = useState<number | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [switching, setSwitching] = useState(false);
  /** True while our own history entry (pushed when the set goes live) is on top: Back then ends the set. */
  const historyEntry = useRef(false);
  /** Bumped by Start and Cancel, so a start that was cancelled while it waited stops there. */
  const attempt = useRef(0);
  const [stage, setStage] = useState<Stage>('idle');
  const [note, setNote] = useState<string | null>(null);
  const [live, setLive] = useState<referee.Live | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [checks, setChecks] = useState<referee.SetupCheck[] | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  // Before counting: the ONE reason it has not started, and amber advice chips (never a gate).
  const [reason, setReason] = useState<string | null>(null);
  const [tipsOpen, setTipsOpen] = useState(true);
  const [view, setView] = useState<referee.BodyView | null>(null);
  const [more, setMore] = useState(false);
  const [repResult, setRepResult] = useState<{ text: string; valid: boolean } | null>(null);
  const repTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // "Save landmarks": this set's pose points (no video), kept on this device until the user saves them.
  const landmarks = useRef(createLandmarkRecorder());
  /** The current set's per-rep cues (knee cues in the close view, pull-up / dip signals), for the landmarks file. */
  const cues = useRef<() => readonly referee.RepCues[]>(() => []);
  // Pull-ups and dips: the counter's per-frame trace (signals + state), for ?debug=1 and the landmarks file.
  const traceOf = useRef<() => readonly referee.TraceRow[] | null>(() => null);
  // For "Save landmarks" (format 2): when the session was made (3-2-1) and went live ("Go"), the "I'm hanging" presses,
  // and the session's decision log, so `npm run replay` judges the frames exactly as this set did.
  const sessionLog = useRef<{ warmFrom: number | null; liveFrom: number | null; events: referee.ReplayEvent[] }>({ warmFrom: null, liveFrom: null, events: [] });
  // Lighting check (every ~500 ms) and the live session, for the manual arm button.
  const lightLog = useRef<LightLog[]>([]);
  const [light, setLight] = useState<LightLog | null>(null);
  const sessionRef = useRef<ReturnType<typeof referee.createSession> | null>(null);
  const [landmarkCount, setLandmarkCount] = useState(0);
  const [avatar, setAvatar] = useState(false);
  const avatarRef = useRef(avatar);
  // Hidden debug view (live angles): add ?debug=1 to the address, or triple-tap the rep count.
  const [debug, setDebug] = useState(() => new URLSearchParams(location.search).has('debug'));
  const debugRef = useRef(debug);
  useEffect(() => { debugRef.current = debug; }, [debug]);
  // Phone tilt for pull-ups / dips (optional, see sensorPitch). Portrait only; no permission prompt is ever shown.
  // Lunges too: the close / low phone's tilt takes the step's perspective out of the torso-drop signal.
  const cycleRule = rule.id === 'pullup' || rule.id === 'dip' || rule.id === 'reverse_lunge';
  useEffect(() => {
    if (!cycleRule || !tiltWithoutAsking(window as unknown as Record<string, unknown>)) return;
    const on = (e: DeviceOrientationEvent) => {
      sensorPitch.current = cameraPitch(e.beta, screen.orientation?.angle ?? 0, facingRef.current);
    };
    window.addEventListener('deviceorientation', on);
    return () => { window.removeEventListener('deviceorientation', on); sensorPitch.current = null; };
  }, [cycleRule]);
  // ?debug=1: the last state changes of the pull-up / dip counter ("attempt starts", "judged: counted"), newest first.
  const [events, setEvents] = useState<string[]>([]);
  const [notCounted, setNotCounted] = useState<string[]>([]);
  const [fps, setFps] = useState(0);
  // Tracking quality: one dot per body part, a plain message when a part is not seen, optional joint names.
  const [quality, setQuality] = useState<PartQuality[] | null>(null);
  const [trackMsg, setTrackMsg] = useState<string | null>(null);
  const [poseStats, setPoseStats] = useState<PoseStats | null>(null);
  // Core body tracker (person lock): "I lost you" while the lock is lost; the objects tip once per set; debug rows.
  const [personMsg, setPersonMsg] = useState<string | null>(null);
  const [objectsTip, setObjectsTip] = useState(false);
  const [lockInfo, setLockInfo] = useState<Record<string, string | number> | null>(null);
  const [labels, setLabels] = useState(false);
  // Camera coach (pull-ups, lunges: referee.REQUIRED): one ranked line about the camera, the fallbacks, the view label.
  const coachOn = rule.id in referee.REQUIRED;
  const [coachOut, setCoachOut] = useState<referee.CoachOut | null>(null);
  const [approxChosen, setApproxChosen] = useState(false);
  const approxRef = useRef(false);
  const [overlayState, setOverlayState] = useState<string>('-');
  // ?debug=1: "Copy camera report" (zoom range, cameras, picture shape); the body's torso size for its wider-view check.
  const torsoNow = useRef<number | null>(null);
  const [probeNote, setProbeNote] = useState<string | null>(null);
  const labelsRef = useRef(labels);
  // "Save test frames": only when tapped, TEST_FRAMES pictures with the skeleton go to this phone's downloads.
  const shots = useRef<{ left: number; nextAt: number; saved: number; failed: number }>({ left: 0, nextAt: 0, saved: 0, failed: 0 });
  const [shotNote, setShotNote] = useState<string | null>(null);
  const portrait = usePortrait();
  const guide = referee.setupGuide(rule);
  // "How to place the phone": the animated guide (squats, push-ups, pull-ups, dips), from a button or on its own when
  // counting is stuck for a few seconds (instead of a red error).
  const placement = guideKind(rule.id, ex.id);
  const [guideOpen, setGuideOpen] = useState(false);
  const [autoGuide, setAutoGuide] = useState(false);
  const [helpHidden, setHelpHidden] = useState(false);
  const [summary, setSummary] = useState<ReturnType<typeof referee.summarize> | null>(null);
  const [save, setSave] = useState<Save | null>(null);
  const pending = useRef<PendingSet | null>(null);
  const practice = practiceReason(ex);
  const hold = rule.kind === 'hold';
  // Close mode (phone on the floor under the face): head and shoulders are enough to start; the session counts.
  const closeOk = referee.supportOf(rule, JUDGE)?.close === true;
  const mirrored = facing === 'user';
  const fullScreen = stage === 'live' || stage === 'starting' || stage === 'setup';
  const targetCheck = targetRaw.trim() === '' ? null : parseManualAmount(targetRaw, hold ? 'time' : 'reps');
  const targetError = targetCheck && !targetCheck.ok ? targetCheck.error : null;

  const setPref = (patch: Partial<AudioPrefs>) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next; setPrefs(next); saveAudioPrefs(localStorage, next);
    if (patch.voice === false) window.speechSynthesis?.cancel();
  };

  const upload = async (set: PendingSet) => {
    setSave({ state: 'saving' });
    try {
      const r = await saveCameraSet(db()!, set);
      removePending(localStorage, set.sessionId);
      setSave({ state: 'saved', xp: r.xp, capped: r.capped });
    } catch (e) {
      setSave({ state: 'failed', error: friendly(e, navigator.onLine) });
    }
  };

  const stop = (finished: boolean, session?: ReturnType<typeof referee.createSession>, sessionId?: string | null) => {
    // (sessionId: null = practice set, nothing to save)
    const r = run.current;
    if (!r) return;
    r.stop = true;
    r.stream.getTracks().forEach((t) => t.stop()); // camera light goes off
    r.pose?.close();
    void r.wake?.release().catch(() => {});
    run.current = null;
    audio.current?.close();
    if (video.current) video.current.srcObject = null;
    exitFullscreen();
    orientationApi()?.unlock?.();
    setConfirmEnd(false); setChecks(null); setCountdown(null); setReason(null); setView(null); setMore(false);
    if (repTimer.current) clearTimeout(repTimer.current);
    if (historyEntry.current) { historyEntry.current = false; history.back(); } // drop our entry; popstate then finds no run
    for (const c of [canvas.current, avatarCanvas.current]) c?.getContext('2d')?.clearRect(0, 0, c.width, c.height); // no stale figure
    if (!finished || !session) return;
    const result = session.finish();
    setSummary(referee.summarize(result));
    setStage('done');
    if (!sessionId) { setSave(practice ? { state: 'practice', why: practice } : null); return; }
    const set: PendingSet = { sessionId, exerciseId: ex.dbId!, exerciseName: ex.name, reps: result.reps, flags: result.flags };
    addPending(localStorage, set); // kept on this device until the server confirms
    pending.current = set;
    void upload(set);
  };

  useEffect(() => {
    // Leaving the tab ends the set (the camera can't keep running in the background); what was counted is kept.
    const away = () => { if (document.hidden) finishRef.current(); };
    // Back (button or gesture) while live ends the set the same way, and keeps what was counted.
    const back = () => { if (historyEntry.current) { historyEntry.current = false; finishRef.current(); } };
    document.addEventListener('visibilitychange', away);
    window.addEventListener('popstate', back);
    return () => {
      historyEntry.current = false; // unmounting because of a navigation: don't undo it with history.back()
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('popstate', back);
      finishRef.current(); // leaving the page mid-set: save what was counted (kept on this device until the server says yes)
      stop(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    if (targetError) return;
    const mine = ++attempt.current;
    setTarget(targetCheck?.ok ? targetCheck.value : null);
    setNote(null); setSummary(null); setLive(null); setHint(null); setSave(null); setConfirmEnd(false); setRepResult(null); setChecks(null); setCountdown(null); setReason(null); setView(null); setQuality(null); setTrackMsg(null); setShotNote(null); pending.current = null;
    backLowSeen.current = false; setBackLowTip(false);
    shots.current = { left: 0, nextAt: 0, saved: 0, failed: 0 };
    landmarks.current.clear(); setLandmarkCount(0); cues.current = () => [];
    finishRef.current = cancel; // hidden tab / leaving the page before the set is live stops the camera, saves nothing
    audio.current = createAudio(() => prefsRef.current);
    audio.current.unlock(); // must happen inside the tap
    if (!window.isSecureContext) { setNote(cameraError(null, false)); setStage('error'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setNote(cameraError({ name: 'NoMediaDevices' }, true)); setStage('error'); return; }
    setStage('starting'); // the fixed full-screen view; real fullscreen on top where the browser allows it
    void enterFullscreen(box.current).then((ok) => { // inside the tap, before any await
      // Android browsers can turn the screen for us once in fullscreen; elsewhere the "rotate" hint stays.
      if (ok && guide.orientation === 'landscape') orientationApi()?.lock?.('landscape').catch(() => {});
    });
    let stream: MediaStream;
    try {
      // The browser asks for permission here, the first time. No microphone.
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facingRef.current, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (e) {
      if (mine !== attempt.current) return;
      exitFullscreen(); setNote(cameraError(e, true)); setStage('error'); return;
    }
    if (mine !== attempt.current) { stream.getTracks().forEach((t) => t.stop()); return; }
    const r = { stream, pose: null as Pose | null, stop: false, wake: null as WakeLockSentinel | null };
    run.current = r;
    const v = video.current!;
    v.srcObject = stream;
    await v.play().catch(() => {});
    setNote('Loading the pose model (about 10–15 MB the first time)…');
    try { r.pose = await loadPose(); } catch {
      if (r.stop) return;
      stop(false); setNote('The referee model did not load. Check your connection and tap Start again.'); setStage('error'); return;
    }
    if (r.stop) { r.pose.close(); return; }

    // Wake lock and Back handling start now: the checklist and countdown are part of the set screen.
    try { r.wake = await navigator.wakeLock?.request('screen') ?? null; } catch { /* screen may dim; not critical */ }
    if (r.stop) { void r.wake?.release().catch(() => {}); return; }
    setNote(null); setStage('setup');
    history.pushState({ prReferee: true }, ''); // same URL; Back now ends the set instead of leaving the page
    historyEntry.current = true;
    finishRef.current = cancel; // nothing counted yet: leaving now just stops the camera

    const aspect = () => v.videoWidth / v.videoHeight;
    const ctx = canvas.current!.getContext('2d')!;
    // The drawn figure has its own filter, hold and fade (core overlay); the counting filter never sees it.
    const overlay = referee.createOverlay();
    const coach = coachOn ? referee.createCoach() : null;
    approxRef.current = false; setApproxChosen(false); setCoachOut(null);
    let people = 1;
    // Before counting: recent frames for the advice chips (setup checks, never a gate). The only gate: the parts the
    // rep is measured on (push-ups: shoulder, elbow, wrist of one arm) clearly seen for about a second.
    const recent: referee.Frame[] = [];
    const gate = createCountGate(gateParts(rule));
    const anyAngle = referee.anyAngleActive(rule, JUDGE);
    const viewOf = anyAngle ? referee.createViewTracker() : null; // the badge before the session judges the view itself
    // Any angle or support checks: only nag about the parts the rep is measured on (facing the camera the feet hide
    // behind the body; loose trousers hide the knees, which is a calm tip, not an error).
    const msgParts = anyAngle || referee.supportOf(rule, JUDGE) ? gateParts(rule).map((p) => `${p}s` as PartId) : undefined;
    let mode: 'setup' | 'countdown' | 'live' = 'setup';
    let cdStart = 0, lastTick = -1;
    // The server set starts with the countdown (its clock caps reps at 0.8 s each); practice sets have none.
    let server: { state: 'pending' | 'ok' | 'err'; id: string | null; err?: string } | null = practice ? { state: 'ok', id: null } : null;
    const startServer = () => {
      if (server) return;
      const s = { state: 'pending' as 'pending' | 'ok' | 'err', id: null as string | null, err: undefined as string | undefined };
      server = s;
      startCameraSet(db()!, ex.dbId!).then((id) => { s.state = 'ok'; s.id = id; }, (e) => { s.state = 'err'; s.err = friendly(e, navigator.onLine); });
    };
    let session: ReturnType<typeof referee.createSession> | null = null;
    // Picks the person among the model's poses, rejects a pose that jumps onto an object, steadies the joints.
    const body = referee.createBodyTracker();
    let lastPersonMsg: string | null = null;
    setPersonMsg(null); setObjectsTip(false); setLockInfo(null);
    let bar: ReturnType<typeof referee.createRepBar> | null = null;
    let barLevel = '', barIdle: boolean | null = null;
    let lastRep: referee.RepEvent | null = null, lastUi = 0, lastT = 0, lastBanner: string | null = null;
    let frames = 0, fpsAt = 0, lastQ = 0, fpsNow = 0;
    // Lighting: sampled every SAMPLE_MS; backlit / dark turns the shadow lift on (?lift=1 / ?lift=0 force it).
    const lightState = referee.createLightState();
    let lightBadAt: number | null = null; // when the setup screen's light turned bad (the tip is shown once)
    const liftParam = new URLSearchParams(location.search).get('lift');
    const liftForce = liftParam === '1' ? true : liftParam === '0' ? false : null;
    let lastLight = -Infinity;
    lightLog.current = [];

    sessionLog.current = { warmFrom: null, liveFrom: null, events: [] };
    // The session starts judging at the 3-2-1 (warm-up: gate and baselines, no reps), so counting is armed at "Go".
    // Rep times still start at "Go" (the server's clock). Back to setup = that session is thrown away.
    const warmUp = (now: number) => {
      session = referee.createSession(rule, aspect(), JUDGE);
      body.reset(); // a new set: let go of the last lock (it locks again when counting is armed)
      session.warmUp();
      session.setLight(lightState.value);
      sessionLog.current = { warmFrom: now, liveFrom: null, events: [] };
    };
    const goLive = (sessionId: string | null) => {
      mode = 'live';
      if (!session) { session = referee.createSession(rule, aspect(), JUDGE); session.setLight(lightState.value); }
      session.goLive();
      sessionLog.current.liveFrom = lastT;
      { const s = session; cues.current = () => s.cues; traceOf.current = () => s.trace; }
      sessionRef.current = session;
      bar = referee.createRepBar(rule, referee.faultsOf(rule, JUDGE));
      setChecks(null); setCountdown(null); setReason(null); setStage('live');
      audio.current?.say('Go');
      finishRef.current = () => stop(true, session!, sessionId);
    };

    // `shown`: the lock-checked landmarks before the counting filter (empty = no pose: the overlay holds, then fades).
    const draw = (shown: referee.Frame, now: number, level: referee.FormLevel, bad: readonly string[], conf: readonly number[], upperOnly: boolean, noFace: boolean) => {
      const c = canvas.current!;
      const w = Math.round(c.clientWidth * devicePixelRatio), h = Math.round(c.clientHeight * devicePixelRatio);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      ctx.clearRect(0, 0, w, h);
      const ov = overlay.push(Object.keys(shown.j).length ? shown : null, now);
      if (ov.state !== lastOverlay) { lastOverlay = ov.state; if (debugRef.current) setOverlayState(ov.state); }
      let pts = new Map<referee.Joint, Pt>(), ghost = new Set<referee.Joint>();
      if (ov.frame) {
        const solid = referee.drawableFrame(ov.frame, aspect(), upperOnly, noFace);
        const kneeSeen = !!(solid.j.left_knee || solid.j.right_knee);
        // The joints this view may draw at all, whatever their visibility (then the unsure ones become ghosts).
        const sure = { t: ov.frame.t, j: Object.fromEntries(Object.entries(ov.frame.j).map(([k, l]) => [k, [l![0], l![1], l![2], 1]])) as referee.Frame['j'] };
        const allowed = new Set((Object.keys(referee.drawableFrame(sure, aspect(), upperOnly, noFace).j) as referee.Joint[]).filter((k) => kneeSeen || !BELOW_WAIST.test(k)));
        ({ pts, ghost } = splitGhost(ov.frame, solid, allowed));
      }
      const look = { ghost, fade: ov.alpha };
      const mirror = facingRef.current === 'user';
      const at = referee.videoToDisplay(aspect(), w, h, mirror, 'cover');
      const unit = at(0, 1)[1] - at(0, 0)[1]; // px per referee unit (1 = image height)
      drawStick(ctx, pts, at, level, bad, (bodyLength(pts) ?? 0.6) * unit, undefined, look);
      if (labelsRef.current) drawLabels(ctx, pts, at, (bodyLength(pts) ?? 0.6) * unit);
      const sh = shots.current;
      if (sh.left > 0 && now >= sh.nextAt) {
        sh.left--; sh.nextAt = now + TEST_FRAME_GAP_MS;
        const n = TEST_FRAMES - sh.left;
        const info = { stats: r.pose!.stats, fps: fpsNow, conf, n };
        void saveTestFrame(v, pts, mirror, level, bad, info).then(
          () => { sh.saved++; setShotNote(sh.left > 0 ? `Saving test frames… ${sh.saved} of ${TEST_FRAMES}` : `Saved ${sh.saved} test frames to this phone’s downloads`); },
          () => { sh.failed++; setShotNote('Could not save a test frame on this browser'); },
        ).finally(() => { if (sh.left === 0) setTimeout(() => { if (shots.current === sh && sh.left === 0) setShotNote(null); }, 4000); });
      }
      const a = avatarCanvas.current;
      if (a && avatarRef.current) {
        const aw = Math.round(a.clientWidth * devicePixelRatio), ah = Math.round(a.clientHeight * devicePixelRatio);
        if (a.width !== aw || a.height !== ah) { a.width = aw; a.height = ah; }
        const actx = a.getContext('2d')!;
        actx.clearRect(0, 0, aw, ah);
        const fit = fitProject(pts, aw, ah, mirror);
        if (fit) drawStick(actx, pts, fit.project as (x: number, y: number) => Pt, level, bad, (bodyLength(pts) ?? 0.6) * fit.scale, undefined, look);
      }
    };

    let lastOverlay = '', lastCoachUi = 0;
    // The frame's capture time (requestVideoFrameCallback metadata) when the browser gives a sane one; a repeated or
    // older time is skipped (the model and both filters need times that only go forward).
    const loop = (_at?: number, meta?: { captureTime?: number }) => {
      if (r.stop) return;
      const now = frameTime(meta, performance.now());
      if (v.readyState >= 2 && now > lastT) {
        lastT = now;
        frames++;
        fpsAt ||= now;
        const lowNow = lightState.value.backlit || lightState.value.dark;
        const lift = liftForce ?? lowNow;
        const det = r.pose!.detect(v, now, { lift, choose: (c) => { people = referee.countPeople(c); return referee.pickPose(c, body.lock); }, redetect: body.wantRedetect(now) });
        const { tracked } = det;
        // The person, or an empty frame when the pose is not them (an object, a jump, lost): then nothing is counted.
        const person = body.push([det.frame], now);
        const frame = person.frame;
        torsoNow.current = referee.bodyPlace(frame)?.size ?? null;
        if (person.tip) { setObjectsTip(true); setTimeout(() => setObjectsTip(false), OBJECTS_TIP_MS); } // once per set
        if (person.message !== lastPersonMsg) { lastPersonMsg = person.message; setPersonMsg(person.message); }
        // Saved landmarks = what the referee saw (steadied, after the person lock), so a replay gives the same reps.
        landmarks.current.push(frame);
        if (now - lastLight >= referee.SUPPORT.LIGHT.SAMPLE_MS) {
          lastLight = now;
          const sample = r.pose!.lightSample(v, Object.keys(frame.j).length ? frame : null);
          if (sample) {
            const st = lightState.push(sample);
            r.pose!.setLowLight(st.backlit || st.dark);
            session?.setLight(st);
            const entry: LightLog = { ...sample, t: now, on: { backlit: st.backlit, dark: st.dark }, lift };
            lightLog.current.push(entry);
            if (lightLog.current.length > 1200) lightLog.current.shift(); // 10 minutes
            setLight(entry);
          }
        }

        if (mode !== 'live') {
          recent.push(frame);
          while (recent.length && now - recent[0].t > SETUP_BUFFER_MS) recent.shift();
          const cs = referee.checkSetup(rule, recent, { aspect: aspect(), phoneMotion: null });
          // Close (phone under the face) or upper-body view (legs out of the picture): head and shoulders are
          // enough to start; the session counts from their size and drop.
          const g0 = referee.genuineFrame(frame, aspect());
          const near = closeOk && (referee.looksClose(g0) || (!referee.lowerBodySeen(frame, aspect()) && !!g0.j.left_shoulder && !!g0.j.right_shoulder));
          const g = gate.push(tracked.conf, now, near);
          if (mode === 'setup' && g.ready) { mode = 'countdown'; cdStart = now; lastTick = -1; startServer(); warmUp(now); }
          else if (mode === 'countdown' && !g.ready) { mode = 'setup'; session = null; } // arms lost during 3-2-1: wait again
          if (mode === 'countdown') session?.push(frame);
          const vw = viewOf ? viewOf(referee.poseView(frame)) : null;
          draw(person.shown, now, g.ready ? 'good' : 'warn', [], tracked.conf, false, vw === 'back');
          const co = coach?.push({ frame: person.shown, t: now, aspect: aspect(), exercise: rule.id, people, dark: lightState.value.dark || lightState.value.backlit, pitchDeg: sensorPitch.current, view: vw }) ?? null;
          if (co && now - lastCoachUi > 200) { lastCoachUi = now; setCoachOut(co); }
          let left: number | null = null;
          if (mode === 'countdown') {
            left = countdownLeft(cdStart, now);
            if (left !== lastTick && left > 0) { lastTick = left; audio.current?.beep('ok'); }
            if (left === 0) {
              const sv = server;
              if (sv?.state === 'err') { stop(false); setNote(`Could not start the set on the server: ${sv.err}`); setStage('error'); return; }
              if (sv?.state === 'ok') goLive(sv.id);
              // still pending: keep the countdown at "Go" until the server answers
            }
          }
          if (now - lastUi > 100) {
            lastUi = now;
            // Backlit / dark: the reason to give first (the parts are unclear because of it), for LIGHT.TIP_MS after
            // the light turned bad; then the setup's own reason (a window that cannot be moved must not hide it).
            const bad = lightState.value.backlit || lightState.value.dark;
            lightBadAt = bad ? lightBadAt ?? now : null;
            const lightBad = bad && !g.ready && now - lightBadAt! < referee.SUPPORT.LIGHT.TIP_MS;
            setChecks(cs); setCountdown(mode === 'countdown' ? left : null); setReason(mode === 'countdown' ? null : lightBad ? referee.GATE_TIPS.light : g.reason); setView(vw);
          }
        } else {
          const s = session!;
          s.setCameraPitch(sensorPitch.current);
          const state = s.push(frame);
          if (state.armed) body.arm(); // counting armed: lock onto the person now in view
          // Seen from behind: no face is drawn (a detector still guesses a nose on the back of the head).
          draw(person.shown, now, state.level, state.mode === 'normal' ? state.badParts : [], tracked.conf, state.mode !== 'normal', state.view === 'back');
          const co = coach?.push({ frame: person.shown, t: now, aspect: aspect(), exercise: rule.id, people, dark: lightState.value.dark || lightState.value.backlit, pitchDeg: sensorPitch.current, view: state.view }) ?? null;
          if (co && now - lastCoachUi > 200) { lastCoachUi = now; setCoachOut(co); }
          // Progress bar: two style writes per frame, no React render, no canvas work.
          // The bar follows the counter's own angle (a squat from the front is not the 2D side angle).
          const counted = state.mode === 'normal' && rule.kind === 'reps' ? state.debug[rule.primary.name] : null;
          const reading = typeof counted === 'number' ? bar!.fromAngle(counted) : bar!.push(frame);
          const fill = barFill.current, bb = barBox.current;
          if (fill && bb) {
            if (reading) fill.style.transform = `scaleY(${reading.value / 100})`;
            if (barLevel !== state.level) { barLevel = state.level; fill.dataset.level = state.level; }
            if (barIdle !== !reading) { barIdle = !reading; bb.classList.toggle('idle', barIdle); }
          }
          const fresh = state.lastRep !== null && state.lastRep !== lastRep;
          if (state.lastRep && fresh) {
            lastRep = state.lastRep;
            audio.current?.beep(lastRep.valid ? 'ok' : 'bad');
            if (!hold || !lastRep.valid) audio.current?.say(repCue(lastRep)); // a plank says nothing every 2 s it's fine
            setRepResult({ text: repLine(lastRep, hold), valid: lastRep.valid });
            // The rep's line is the one message for 2 s, then the live message comes back.
            if (repTimer.current) clearTimeout(repTimer.current);
            repTimer.current = setTimeout(() => setRepResult(null), 2000);
          } else if (state.banner && state.banner !== lastBanner) {
            audio.current?.say(shortCue(state.banner));
          }
          lastBanner = state.banner;
          // React updates at most 10 times a second (the figure draws every frame); a new rep updates at once so the count matches its line
          if (fresh || now - lastUi > 100) {
            lastUi = now;
            setLive(state);
            if (debugRef.current) {
              setEvents((s.trace ?? []).filter((r) => r.event).slice(-3).reverse().map((r) => `${(r.t / 1000).toFixed(1)}s ${r.state}: ${r.event}`));
              // Every motion NOT counted, with its reason (the last three).
              setNotCounted(s.decisions.filter((d) => d.kind !== 'counted').slice(-3).reverse()
                .map((d) => `${(d.at_ms / 1000).toFixed(1)}s ${d.kind}${d.excursion != null ? ` (${d.excursion})` : ''}: ${d.reason ?? '-'}`));
            }
            setHint(state.banner);
            setView(state.view);
            if (!backLowSeen.current && state.view === 'back' && state.debug.low_camera === true) {
              backLowSeen.current = true; setBackLowTip(true);
              setTimeout(() => setBackLowTip(false), BACK_LOW_TIP_MS);
            }
          }
        }
        if (now - lastQ > 200) { // the quality dots and message: 5 times a second is plenty
          lastQ = now;
          setQuality(partQuality(tracked.conf));
          setTrackMsg(qualityMessage(tracked.conf, msgParts));
          setPoseStats(r.pose!.stats);
          if (debugRef.current) {
            const sc = body.lock.score, st = body.steady.info;
            setLockInfo({
              lock: body.lock.state, person_score: sc.score, person_why: sc.why.slice(0, 2).join('; ') || '-',
              poses: det.poses, picked: det.picked + (det.fromRedetect ? ' (re-detect)' : ''),
              held: [...st.boneHeld.map((j) => `${j} (bone)`), ...st.gapHeld.map((j) => `${j} (gap)`)].slice(0, 3).join(', ') || '-',
            });
          }
          setLandmarkCount(landmarks.current.size);
        }
        if (now - fpsAt >= 1000) { fpsNow = Math.round((frames * 1000) / (now - fpsAt)); setFps(fpsNow); frames = 0; fpsAt = now; }
      }
      if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
    };
    loop();
  };

  /** Cancel while the camera or model is still loading (nothing was counted yet). */
  const cancel = () => {
    attempt.current++;
    finishRef.current = () => {};
    if (run.current) stop(false); else exitFullscreen();
    setNote(null); setStage('idle');
  };

  /** Swap front/back. Before Start it only changes the choice; while live it swaps the stream and the set keeps going. */
  const switchCamera = async () => {
    const next: 'user' | 'environment' = facingRef.current === 'user' ? 'environment' : 'user';
    const r = run.current;
    if (!r) { facingRef.current = next; setFacing(next); return; }
    setSwitching(true);
    const old = r.stream;
    old.getTracks().forEach((t) => t.stop()); // many phones can't open both cameras at once
    const open = (f: 'user' | 'environment') =>
      navigator.mediaDevices.getUserMedia({ video: { facingMode: f, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    let stream: MediaStream | null = null, got: 'user' | 'environment' = next;
    try { stream = await open(next); } catch {
      got = facingRef.current;
      try { stream = await open(got); } catch { /* both failed: handled below */ }
    }
    setSwitching(false);
    if (run.current !== r) { stream?.getTracks().forEach((t) => t.stop()); return; } // the set ended meanwhile
    if (!stream) { setNote('Camera stopped. Tap Finish to keep your reps.'); return; }
    setNote(got !== next ? 'Could not switch camera on this phone.' : null);
    r.stream = stream;
    facingRef.current = got; setFacing(got);
    const v = video.current!;
    v.srcObject = stream;
    await v.play().catch(() => {});
  };

  const pickSide = (s: BarSide) => { setBarSide(s); saveBarSide(localStorage, s); };

  const shown = (n: number) => (hold ? `${n * (rule.kind === 'hold' ? rule.secondsPerRep : 1)} s` : String(n));
  const level = live?.level ?? 'good';
  const valid = live?.valid ?? 0;
  const secs = rule.kind === 'hold' ? rule.secondsPerRep : null;
  const scale = rule.kind === 'reps' ? referee.barScale(rule, referee.faultsOf(rule, JUDGE)) : null;

  const debugRows = {
    ...(live?.debug ?? {}), fps,
    ...Object.fromEntries(events.map((e, i) => [`event${i + 1}`, e])),
    ...(stage === 'live' ? { armed: live?.armed ? 'yes' : 'no' } : {}),
    ...Object.fromEntries(notCounted.map((e, i) => [`not_counted${i + 1}`, e])),
    ...(poseStats ? { library: `tasks-vision ${poseStats.library}`, ms_median: poseStats.msMedian, ms_p95: poseStats.msP95, has_visibility: String(poseStats.hasVisibility ?? '-'), has_presence: String(poseStats.hasPresence ?? '-') } : {}),
    overlay: overlayState,
    ...(coachOut ? { coach_mode: coachOut.mode, coach_view: coachOut.view, coach_msg: coachOut.message.key, coach_parts: Object.entries(coachOut.groups).filter(([, on]) => on).map(([g]) => g).join(',') || '-' } : {}),
    ...(poseStats ? { model: poseStats.tier + (poseStats.switching ? ' → lite' : ''), delegate: poseStats.delegate, turn: `${poseStats.rotation}°`, ms: poseStats.frameMs, lift: poseStats.lifted, low_conf_mode: poseStats.low, num_poses: poseStats.numPoses, redetects: `${poseStats.redetects} (${poseStats.retracks} moved)` } : {}),
    ...(lockInfo ?? {}),
    ...(light ? { light_person: light.person, light_bg: light.ring, light_contrast: light.contrast, light_mean: light.mean, light_state: light.on.backlit ? 'backlit' : light.on.dark ? 'dark' : 'ok' } : {}),
    ...(checks ? Object.fromEntries(checks.map((c) => [c.id, c.ok ? 'ok' : 'no'])) : {}) };
  const toggleAvatar = () => { avatarRef.current = !avatarRef.current; setAvatar(avatarRef.current); };
  const toggleLabels = () => { labelsRef.current = !labelsRef.current; setLabels(labelsRef.current); };
  const saveShots = () => {
    if (shots.current.left > 0) return;
    shots.current = { left: TEST_FRAMES, nextAt: 0, saved: 0, failed: 0 };
    setShotNote('Saving test frames…');
  };
  const savingShots = shotNote?.startsWith('Saving') ?? false;
  const saveLandmarks = () => {
    const rec = landmarks.current;
    if (!rec.size) return;
    const when = new Date();
    const v = video.current;
    const aspect = v && v.videoWidth ? v.videoWidth / v.videoHeight : 0;
    try {
      const s = sessionRef.current, log = sessionLog.current;
      const done = s?.decisions.filter((d) => d.kind === 'counted' || d.kind === 'partial' || d.kind === 'not_counted');
      const session = s ? {
        options: JUDGE, version: referee.REFEREE_VERSION, commit: BUILD_COMMIT, warmFrom: log.warmFrom, liveFrom: log.liveFrom, events: log.events,
        decisions: s.decisions, counted: done!.filter((d) => d.kind !== 'not_counted').length, attempts: done!.length,
        sensorPitch: sensorPitch.current,
      } : null;
      downloadText(landmarkFile(rec.frames(), { exercise: rule.id, aspect, savedAt: when, cues: cues.current(), trace: traceOf.current(), light: lightLog.current, session }, rec.dropped), landmarkFileName(rule.id, when));
      setShotNote(`Saved ${rec.size} frames of landmarks to this phone’s downloads`);
    } catch { setShotNote('Could not save the landmarks on this browser'); }
    setTimeout(() => setShotNote(null), 4000);
  };
  const armedLive = stage === 'live' && !!live?.armed;
  const coachLine = coachUi(coachOn ? coachOut : null, { approxChosen: approxChosen || armedLive, armed: armedLive, counted: live?.count ?? 0 });
  const chooseApprox = () => {
    approxRef.current = true; setApproxChosen(true);
    // Pull-ups: start counting now (the same as "I'm hanging"); lunges count by body position anyway.
    if (sessionRef.current && live?.manualArm) { sessionRef.current.armNow(); sessionLog.current.events.push({ t: performance.now(), kind: 'manual_arm' }); }
  };
  // "Count by hand instead": nothing has been counted, so stopping the camera loses nothing; the hand log below is
  // the existing one (saved on this phone only, no XP).
  const countByHand = () => {
    cancel();
    setTimeout(() => { const el = document.getElementById('amount'); el?.scrollIntoView({ block: 'center' }); el?.focus(); }, 0);
  };
  const copyCameraReport = async () => {
    const track = run.current?.stream.getVideoTracks()[0];
    if (!track) { setProbeNote('Start the camera first'); return; }
    setProbeNote('Checking the camera…');
    try {
      const text = probeText(await probeCamera(track, facingRef.current, () => torsoNow.current));
      try { await navigator.clipboard.writeText(text); setProbeNote('Camera report copied'); } catch { setProbeNote(text); }
    } catch (e) { setProbeNote(`Camera report failed: ${(e as Error).name}`); }
  };
  const spot = coachOn ? referee.SPOT_CARD[rule.id] ?? null : null;
  const closeMode = stage === 'live' && live?.mode === 'close';
  const lowCam = stage === 'live' && live?.debug.low_camera === true;
  const upperMode = stage === 'live' && live?.mode === 'upper';
  // The ONE message over the video while counting: most important first (lib/referee/message.ts).
  const picked = pickMessage({
    note, rep: repResult, banner: (stage === 'live' ? personMsg : null) ?? hint, track: coachLine.text ?? (closeMode || upperMode ? null : trackMsg),
    tip: shotNote ?? (objectsTip ? referee.OBJECTS_TIP : null) ?? (backLowTip ? BACK_LOW_TIP : null) ?? live?.tip ?? null,
    idle: live?.phase === 'waiting' ? (hold ? 'Get into position' : guide.posture === 'standing' ? 'Stand tall, your whole body in view' : 'Get in the start position, arms straight') : 'Good form',
    calm: calmBanners(referee),
  });
  // Counting stuck (body not in the picture, not in the start position): after a few seconds the guide shows itself.
  const stuck = placement !== null && cantCount({
    stage, countdown, reason, holdReason: HOLD_REASON, message: stage === 'live' ? picked : null, track: trackMsg,
    outOfFrame: referee.INTEGRITY_REASONS.out_of_frame, inPosition: live?.inPosition ?? null,
    onBar: placement === 'pullup' || placement === 'dip',
  });
  const helpShown = stuck && autoGuide && !helpHidden && placement !== null && fullScreen;
  // With the guide up, the same words are a calm "here is how", not a red error.
  const message = helpShown && picked.tone === 'bad' ? { ...picked, tone: 'calm' as const } : picked;
  // Amber advice while counting has not started (hidden once live): never a gate.
  // Stuck for AUTO_GUIDE_MS: show the guide. Fixed: hide it, and a later problem may show it again.
  useEffect(() => {
    const t = stuck
      ? setTimeout(() => setAutoGuide(true), AUTO_GUIDE_MS)
      : setTimeout(() => { setAutoGuide(false); setHelpHidden(false); }, 0);
    return () => clearTimeout(t);
  }, [stuck]);
  const tips = stage === 'setup' ? setupTips(checks, { portrait, landscapeBest: guide.orientation === 'landscape', frontOk: referee.anyAngleActive(rule, JUDGE) }) : [];

  return (
    <section className="stack" aria-labelledby="cam-title" style={{ gap: 'var(--s-md)' }}>
      <h2 id="cam-title" style={{ margin: 0 }}>Camera referee</h2>
      <SetupGuide rule={rule} />
      {practice && <p className="banner" style={{ margin: 0 }}>{practice}</p>}
      {minor && ex.difficulty === 'Hard' && <p className="banner" style={{ margin: 0 }}>{UNDER_18_NOTE}</p>}

      {/* Idle: a small placeholder. Starting/setup/live: the same element becomes the full-screen camera (.cam-full). */}
      <div ref={box} className={fullScreen ? 'cam cam-full' : 'cam'} data-bar={barSide}
        role={fullScreen ? 'dialog' : undefined} aria-modal={fullScreen || undefined} aria-label={fullScreen ? `${ex.name} camera referee` : undefined}>
        <video ref={video} playsInline muted aria-label="Your camera preview"
          style={{ transform: mirrored ? 'scaleX(-1)' : 'none', display: fullScreen ? 'block' : 'none' }} />
        <canvas ref={canvas} aria-hidden="true" />
        {fullScreen && (
          <>
            <canvas ref={avatarCanvas} className="cam-avatar" aria-hidden="true" hidden={!avatar} />
            <div className="cam-top">
              <div className="cam-badges">
                {stage === 'live' && (
                  <span className={`form-light ${level}`} role="status" aria-label={`Form: ${LEVEL_TEXT[level]}`}>
                    <span className="dot" aria-hidden="true" />{LEVEL_TEXT[level]}
                  </span>
                )}
                {closeMode ? <span className="cam-view close" aria-label="Close mode: counting from your face and shoulders">Close mode</span>
                  : upperMode ? <span className="cam-view close" aria-label="Upper-body view: counting from your head and shoulders, depth is estimated">Upper-body view</span>
                  : coachOn && coachOut ? <span className="cam-view" aria-label={coachOut.view === 'unsure' ? 'View: unsure' : `Judging from the ${coachOut.view}${lowCam ? ', phone low' : ''}`}>{coachOut.view === 'back' && lowCam ? BACK_LOW_TEXT : VIEW_TEXT[coachOut.view]}</span>
                  : view && <span className="cam-view" aria-label={`Judging from the ${view}${lowCam ? ', phone low' : ''}`}>{view === 'back' && lowCam ? BACK_LOW_TEXT : VIEW_TEXT[view]}</span>}
                {/* Pull-ups with the bar and wrists off the picture: counted by the body's own range, not chin-over-bar. */}
                {stage === 'live' && live?.rangeBased && <span className="cam-view range" role="note">{live.rangeLabel ?? referee.RANGE_LABEL}</span>}
                {/* Count tier: a label on this phone only (no effect on what is sent or on XP). */}
                {coachOn && armedLive && !live?.rangeBased && <span className="cam-view" role="note">{referee.TIER_TEXT[referee.countTier({ rangeBased: false })]}</span>}
              </div>
              <div className="cam-count" aria-live="polite" aria-atomic="true" onClick={(e) => { if (e.detail === 3) setDebug((d) => !d); }}>
                {countdown !== null && stage === 'setup' ? (
                  <><strong aria-label={countdown > 0 ? `Starting in ${countdown}` : 'Go'}>{countdown > 0 ? countdown : 'Go'}</strong><span>Get ready</span></>
                ) : (
                  <>
                    <strong>{repHeadline(valid, target, secs)}</strong>
                    <span>{stage === 'live' ? repSubline(valid, live?.count ?? 0, hold) : 'Counting starts by itself'}</span>
                  </>
                )}
              </div>
            </div>
            {quality && (
              <ul className="cam-quality" aria-label="Tracking quality">
                {(closeMode || upperMode ? withoutLowerBody(quality) : quality).map((q) => (
                  <li key={q.id} className={q.level} aria-label={`${q.label}: ${q.level === 'good' ? 'clearly seen' : q.level === 'warn' ? 'partly seen' : 'not seen'}`}>
                    <span className="dot" aria-hidden="true" />
                    <span aria-hidden="true">{q.label}</span>
                  </li>
                ))}
              </ul>
            )}
            {debug && (
              <dl className="cam-debug" aria-label="Debug values">
                {Object.entries(debugRows).map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{String(val)}</dd></div>)}
                <div><dt>camera</dt><dd><button type="button" onClick={() => void copyCameraReport()}>Copy camera report</button>{probeNote && <pre className="cam-probe">{probeNote}</pre>}</dd></div>
              </dl>
            )}
            {scale && stage === 'live' && (
              <div ref={barBox} className="rep-bar idle" role="img"
                aria-label={`Rep depth bar: rises as you push up. The line marks the depth needed for the rep to count.`}>
                <div ref={barFill} className="fill" data-level="good" />
                <div className="tick" style={{ bottom: `${scale.tick}%` }} />
              </div>
            )}
            {helpShown && <PlacementHelp kind={placement!} reason={stage === 'setup' ? reason : message.text} onClose={() => setHelpHidden(true)} />}
            <div className="cam-bottom">
              {stage === 'starting' && <p role="status" className="cam-hint">{note ?? 'Starting the camera…'}</p>}
              {shotNote && stage !== 'live' && <p role="status" className="cam-hint">{shotNote}</p>}
              {stage === 'setup' && tips.length > 0 && (
                <div className="cam-tips">
                  <button type="button" className="cam-tips-toggle" aria-expanded={tipsOpen} aria-controls="cam-tip-list" onClick={() => setTipsOpen((o) => !o)}>
                    Tips {tips.length}<span aria-hidden="true">{tipsOpen ? ' ▾' : ' ▸'}</span>
                  </button>
                  {/* Advice only: counting starts without these. */}
                  <ul id="cam-tip-list" hidden={!tipsOpen} aria-label="Tips (optional, counting does not wait for these)">
                    {tips.map((t) => <li key={t.id}>{t.text}</li>)}
                    {closeOk && <li className="cam-tip-diagram"><DistanceDiagram /></li>}
                  </ul>
                </div>
              )}
              {stage === 'setup' && countdown === null && !helpShown && (
                <p role="status" className="cam-hint bad">{coachLine.text ?? reason ?? 'Looking for you…'}</p>
              )}
              {spot && stage === 'setup' && countdown === null && (
                <details className="cam-spot">
                  <summary>{spot.title}</summary>
                  <ul>{spot.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                </details>
              )}
              {(coachLine.offerApprox && stage === 'live') || coachLine.offerManual ? (
                <div className="cam-fallback" role="group" aria-label="The camera cannot see enough">
                  {coachLine.offerApprox && stage === 'live' && <button type="button" className="cam-place" onClick={chooseApprox}>{referee.COACH_TEXT.approx}</button>}
                  {coachLine.offerManual && <button type="button" className="cam-place" onClick={countByHand}>{referee.COACH_TEXT.manual}</button>}
                </div>
              ) : null}
              {placement && (stage === 'setup' || stage === 'starting') && !helpShown && (
                <button type="button" className="cam-place" onClick={() => setGuideOpen(true)}>How to place the phone</button>
              )}
              {stage === 'live' && (
                // ONE short message at a time (never stacked banners): the most important one.
                <p role="status" className={`cam-hint one ${message.tone}`}>{message.text}</p>
              )}
              {stage === 'live' && live?.manualArm && (
                // Pull-ups / dips not armed for ~5 s (e.g. a backlit silhouette): the user can say they are in position.
                // Only the posture and steady-time checks are waived; walking and someone else stepping in still count for nothing.
                <button type="button" className={coachLine.bigManual ? 'cam-place big' : 'cam-place'} onClick={() => { sessionRef.current?.armNow(); sessionLog.current.events.push({ t: performance.now(), kind: 'manual_arm' }); }}>{referee.MANUAL_ARM_LABEL}</button>
              )}
              {confirmEnd ? (
                <div className="cam-controls" role="group" aria-label="End this set?">
                  <span className="cam-ask">End this set?</span>
                  <button type="button" onClick={() => setConfirmEnd(false)}>Keep going</button>
                  <button type="button" className="primary" onClick={() => finishRef.current()}>End set</button>
                </div>
              ) : (
                <div className="cam-controls">
                  <button type="button" aria-pressed={prefs.sound} onClick={() => setPref({ sound: !prefs.sound })}>{prefs.sound ? 'Sound on' : 'Sound off'}</button>
                  <button type="button" aria-pressed={prefs.voice} onClick={() => setPref({ voice: !prefs.voice })}>{prefs.voice ? 'Voice on' : 'Voice off'}</button>
                  <button type="button" onClick={switchCamera} disabled={switching || stage === 'starting'}
                    aria-label={`Camera: ${facing === 'user' ? 'front' : 'back'}. Switch camera.`}>Flip</button>
                  <button type="button" aria-expanded={more} aria-controls="cam-more" onClick={() => setMore((m) => !m)}>More</button>
                  {more && (
                    <div id="cam-more" className="cam-more" role="group" aria-label="More options">
                      {placement && <button type="button" onClick={() => setGuideOpen(true)}>How to place the phone</button>}
                      <button type="button" aria-pressed={avatar} onClick={toggleAvatar}>Avatar</button>
                      <button type="button" aria-pressed={labels} onClick={toggleLabels} aria-label="Show body part names">Names</button>
                      <button type="button" onClick={saveShots} disabled={stage === 'starting' || savingShots}
                        aria-label={`Save test frames: ${TEST_FRAMES} pictures with the skeleton, to this phone's downloads. Nothing is uploaded.`}>Save test frames</button>
                      <button type="button" onClick={saveLandmarks} disabled={landmarkCount === 0}
                        aria-label="Save landmarks: this set's pose points, no video, as a small file in this phone's downloads. Nothing is uploaded.">Save landmarks</button>
                    </div>
                  )}
                  <button type="button" className="primary finish" onClick={() => (stage === 'live' ? setConfirmEnd(true) : cancel())}>
                    {stage === 'live' ? 'Finish' : 'Cancel'}
                  </button>
                </div>
              )}
            </div>
          </>
        )}
        {placement && <PlacementDialog kind={placement} open={guideOpen} onClose={() => setGuideOpen(false)} />}
        {!fullScreen && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
            <p className="muted" style={{ margin: 0 }}>Camera is off. It turns on only when you tap Start, and fills the screen.</p>
          </div>
        )}
      </div>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" aria-pressed={prefs.sound} onClick={() => setPref({ sound: !prefs.sound })}>{prefs.sound ? 'Sound on' : 'Sound off'}</button>
        <button type="button" aria-pressed={prefs.voice} onClick={() => setPref({ voice: !prefs.voice })}>{prefs.voice ? 'Voice on' : 'Voice off'}</button>
        <button type="button" onClick={switchCamera} aria-label={`Camera: ${facing === 'user' ? 'front' : 'back'}. Tap to switch.`}>
          {facing === 'user' ? 'Front camera' : 'Back camera'}
        </button>
        {placement && <button type="button" onClick={() => setGuideOpen(true)}>How to place the phone</button>}
      </div>

      {!hold && (
        <div className="row" role="group" aria-labelledby="bar-side" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span id="bar-side" className="small muted">Depth bar side</span>
          <button type="button" aria-pressed={barSide === 'left'} onClick={() => pickSide('left')}>Left</button>
          <button type="button" aria-pressed={barSide === 'right'} onClick={() => pickSide('right')}>Right</button>
        </div>
      )}

      {variant && (
        // Before a set: switching swaps the whole exercise, so it is locked while a set runs or waits to be saved.
        <fieldset className="variant" disabled={fullScreen || save?.state === 'saving' || save?.state === 'failed'} aria-describedby="variant-note">
          <legend className="small">Which push-up?</legend>
          <div className="row" style={{ gap: 8 }}>
            {VARIANTS.map((v) => (
              <label key={v.id} className={variant.value === v.id ? 'variant-opt on' : 'variant-opt'}>
                <input type="radio" name="pushup-variant" value={v.id} checked={variant.value === v.id} onChange={() => variant.onChange(v.id)} />
                {v.label}
              </label>
            ))}
          </div>
          <p id="variant-note" className="small muted" style={{ margin: 0 }}>
            {save?.state === 'saving' || save?.state === 'failed' ? 'Finish saving this set before you switch.' : VARIANTS.find((v) => v.id === variant.value)!.note}
          </p>
        </fieldset>
      )}

      <label className="stack" style={{ gap: 4 }}>
        <span className="small">{hold ? 'Target seconds (optional)' : 'Target reps (optional)'}</span>
        <input inputMode="numeric" value={targetRaw} onChange={(e) => setTargetRaw(e.target.value)} placeholder={hold ? 'e.g. 60' : 'e.g. 20'}
          aria-invalid={targetError ? true : undefined} aria-describedby={targetError ? 'target-err' : undefined} />
        {targetError && <span id="target-err" className="field-err">{targetError}</span>}
      </label>

      {note && !fullScreen && <p className={stage === 'error' ? 'banner err' : 'banner'} role={stage === 'error' ? 'alert' : 'status'} style={{ margin: 0 }}>{note}</p>}

      <button type="button" className="primary" onClick={start} disabled={fullScreen || !!targetError}>
        {stage === 'done' ? 'Start another set' : 'Start'}
      </button>

      {summary && (
        <section className="card stack" aria-labelledby="sum" aria-live="polite">
          <h3 id="sum" style={{ margin: 0 }}>{hold ? `${shown(summary.valid)} held with good form` : `${summary.valid} of ${summary.total} reps counted`}</h3>
          {summary.formPct !== null && <p className="muted" style={{ margin: 0 }}>Form {summary.formPct}%</p>}
          {summary.flagged.map((f) => <p key={f.rep} style={{ margin: 0 }}>{hold ? `Part ${f.rep}` : `Rep ${f.rep}`} not counted: {f.what}{f.fix ? `: ${f.fix}` : ''}</p>)}
          {summary.tips.slice(0, 3).map((t) => <p key={t.rep} className="muted small" style={{ margin: 0 }}>Rep {t.rep} counted. Tip: {t.tip}</p>)}
          {summary.unverified && (
            <p className="banner" style={{ margin: 0 }}>
              <strong>{summary.unverified}.</strong> Knee push-ups can’t be detected without the legs in view. For an exact check put the phone about 2 m away.
            </p>
          )}
          {summary.warning && <p className="banner err" style={{ margin: 0 }}>{summary.warning}</p>}
          {save?.state === 'saving' && <p className="muted" role="status" style={{ margin: 0 }}>Saving…</p>}
          {save?.state === 'saved' && (
            <p role="status" style={{ margin: 0, color: 'var(--mint)' }}>
              Saved{save.xp !== null ? `: +${save.xp} XP` : ''}.{save.capped ? ' Some reps were too fast to count for XP.' : ''}
            </p>
          )}
          {save?.state === 'failed' && (
            <div className="stack" style={{ gap: 8 }}>
              <p className="banner err" role="alert" style={{ margin: 0 }}>Not saved yet: {save.error.replace(/[.!]?$/, '.')} The set is kept on this device.</p>
              <button type="button" onClick={() => pending.current && upload(pending.current)}>Try saving again</button>
            </div>
          )}
          {save?.state === 'practice' && <p className="muted small" style={{ margin: 0 }}>Practice set: not saved, earns no XP.</p>}
        </section>
      )}

      <p className="muted small" style={{ margin: 0 }}>
        Privacy: the video stays on this device. The pose model runs inside your browser; only rep results are sent, and only for sets that are saved.
      </p>
    </section>
  );
}

/** Setup tip: where the phone works best. Side view of the floor: phone upright 1.5–2 m away, the whole body in view. */
function DistanceDiagram() {
  return (
    <figure className="cam-diagram" aria-label="Diagram: stand the phone up on the floor 1.5 to 2 metres away, so your whole body, head to feet, is in view">
      <svg viewBox="0 0 200 64" width="84" height="27" aria-hidden="true">
        <line x1="4" y1="56" x2="196" y2="56" stroke="currentColor" strokeOpacity=".5" strokeWidth="2" />
        <rect x="10" y="30" width="8" height="26" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M18 34 L120 22 M18 34 L190 52" stroke="currentColor" strokeOpacity=".35" strokeDasharray="3 3" />
        <circle cx="178" cy="30" r="5" fill="currentColor" />
        <path d="M173 34 L110 46 M170 35 L170 56 M110 46 L104 56" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
        <path d="M22 12 L110 12" stroke="currentColor" strokeWidth="1.5" markerEnd="url(#a)" markerStart="url(#a)" />
        <defs><marker id="a" viewBox="0 0 6 6" refX="3" refY="3" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L6 3 L0 6z" fill="currentColor" /></marker></defs>
        <text x="66" y="9" textAnchor="middle" fontSize="9" fill="currentColor">1.5–2 m</text>
      </svg>
      <figcaption>Phone 1.5–2 m away, whole body in view</figcaption>
    </figure>
  );
}
