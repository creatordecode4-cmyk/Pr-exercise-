'use client';
// Camera referee in the browser. The camera starts only when the user taps Start (the browser asks permission
// the first time). This device's own camera only. Frames go to the pose model in this tab and nowhere else;
// only rep results (count, valid, reason, form score, angles) are uploaded, and only for sets that can be saved.
// Counting and form rules are the shared referee (packages/core/referee), the same code as the phone app.
import { canSaveCameraSet, referee, UNDER_18_NOTE, type CatalogExercise } from '@pr/core';
import { saveCameraSet, startCameraSet } from '@pr/data';
import { useEffect, useRef, useState } from 'react';
import { db, friendly } from '../../lib/db';
import { drawSkeleton } from '../../lib/pose/draw';
import { detect, loadPose, type Pose } from '../../lib/pose/landmarker';
import { cameraError } from '../../lib/pose/names';
import { createAudio, type Audio } from '../../lib/referee/audio';
import { addPending, loadAudioPrefs, removePending, repCue, saveAudioPrefs, shortCue, type AudioPrefs, type PendingSet } from '../../lib/referee/feedback';

type Stage = 'idle' | 'starting' | 'live' | 'done' | 'error';
type Save = { state: 'saving' } | { state: 'saved'; xp: number | null; capped: boolean } | { state: 'failed'; error: string } | { state: 'practice'; why: string };
/** How long a per-rep message ("Go lower…") stays up after the rep. */
const REP_HINT_MS = 2500;
const LEVEL_TEXT: Record<referee.FormLevel, string> = { good: 'Good form', warn: 'Check form', bad: 'Fix form' };

export function practiceReason(ex: CatalogExercise): string | null {
  if (canSaveCameraSet(ex)) return null;
  if (ex.camera === 'basic') return 'Best-effort camera: this is a practice set and is not saved. Reps are counted as a guide, not verified.';
  return 'Practice set: this exercise can’t be saved yet (it isn’t in the database). Reps are counted and checked on this device only.';
}

export function CameraReferee({ ex, rule, minor }: { ex: CatalogExercise; rule: referee.Exercise; minor: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<{ stream: MediaStream; pose: Pose | null; stop: boolean; wake: WakeLockSentinel | null } | null>(null);
  const finishRef = useRef<() => void>(() => {});
  // Shell renders this only on the client, after sign-in, so localStorage is there on the first render.
  const [prefs, setPrefs] = useState<AudioPrefs>(() => loadAudioPrefs(localStorage));
  const prefsRef = useRef(prefs);
  const audio = useRef<Audio | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [stage, setStage] = useState<Stage>('idle');
  const [note, setNote] = useState<string | null>(null);
  const [live, setLive] = useState<referee.Live | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [summary, setSummary] = useState<ReturnType<typeof referee.summarize> | null>(null);
  const [save, setSave] = useState<Save | null>(null);
  const pending = useRef<PendingSet | null>(null);
  const practice = practiceReason(ex);
  const hold = rule.kind === 'hold';
  const mirrored = facing === 'user';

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
    const r = run.current;
    if (!r) return;
    r.stop = true;
    r.stream.getTracks().forEach((t) => t.stop()); // camera light goes off
    r.pose?.landmarker.close();
    void r.wake?.release().catch(() => {});
    run.current = null;
    audio.current?.close();
    if (video.current) video.current.srcObject = null;
    const c = canvas.current; // no stale skeleton over "Camera is off"
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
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
    document.addEventListener('visibilitychange', away);
    return () => { document.removeEventListener('visibilitychange', away); stop(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    setNote(null); setSummary(null); setLive(null); setHint(null); setSave(null); pending.current = null;
    audio.current = createAudio(() => prefsRef.current);
    audio.current.unlock(); // must happen inside the tap
    if (!window.isSecureContext) { setNote(cameraError(null, false)); setStage('error'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setNote(cameraError({ name: 'NoMediaDevices' }, true)); setStage('error'); return; }
    setStage('starting');
    let stream: MediaStream;
    try {
      // The browser asks for permission here, the first time. No microphone.
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    } catch (e) {
      setNote(cameraError(e, true)); setStage('error'); return;
    }
    const r = { stream, pose: null as Pose | null, stop: false, wake: null as WakeLockSentinel | null };
    run.current = r;
    const v = video.current!;
    v.srcObject = stream;
    await v.play().catch(() => {});
    setNote('Loading the referee model (about 10 MB the first time)…');
    try { r.pose = await loadPose(); } catch {
      stop(false); setNote('The referee model did not load. Check your connection and tap Start again.'); setStage('error'); return;
    }
    if (r.stop) { r.pose.landmarker.close(); return; }

    // Server time starts here, so it starts right before the first rep (it caps reps at 0.8 s each).
    let sessionId: string | null = null;
    if (!practice) {
      try { sessionId = await startCameraSet(db()!, ex.dbId!); } catch (e) {
        stop(false); setNote(`Could not start the set on the server: ${friendly(e, navigator.onLine)}`); setStage('error'); return;
      }
      if (r.stop) return;
    }
    try { r.wake = await navigator.wakeLock?.request('screen') ?? null; } catch { /* screen may dim; not critical */ }
    setNote(null); setStage('live');

    const aspect = v.videoWidth / v.videoHeight;
    const session = referee.createSession(rule, aspect);
    const ctx = canvas.current!.getContext('2d')!;
    let lastRep: referee.RepEvent | null = null, lastRepAt = 0, lastUi = 0, lastT = 0, lastBanner: string | null = null;
    const loop = () => {
      if (r.stop) return;
      const now = performance.now();
      if (v.readyState >= 2 && now > lastT) {
        lastT = now;
        const frame = detect(r.pose!, v, now);
        const state = frame ? session.push(frame) : session.live;
        const c = canvas.current!;
        const w = Math.round(c.clientWidth * devicePixelRatio), h = Math.round(c.clientHeight * devicePixelRatio);
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
        drawSkeleton(ctx, frame, aspect, mirrored, state.badParts, state.level);
        if (state.lastRep && state.lastRep !== lastRep) {
          lastRep = state.lastRep; lastRepAt = now;
          audio.current?.beep(lastRep.valid ? 'ok' : 'bad');
          if (!hold || !lastRep.valid) audio.current?.say(repCue(lastRep)); // a plank says nothing every 2 s it's fine
        } else if (state.banner && state.banner !== lastBanner) {
          audio.current?.say(shortCue(state.banner));
        }
        lastBanner = state.banner;
        if (now - lastUi > 100) { // React updates at most 10 times a second; the skeleton draws every frame
          lastUi = now;
          setLive(state);
          setHint(state.banner ?? (lastRep?.reason && now - lastRepAt < REP_HINT_MS ? lastRep.reason : null));
        }
      }
      if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
    };
    loop();
    finishRef.current = () => stop(true, session, sessionId);
  };

  const shown = (n: number) => (hold ? `${n * (rule.kind === 'hold' ? rule.secondsPerRep : 1)} s` : String(n));
  const level = live?.level ?? 'good';

  return (
    <section className="stack" aria-labelledby="cam-title" style={{ gap: 'var(--s-md)' }}>
      <h2 id="cam-title" style={{ margin: 0 }}>Camera referee</h2>
      <p className="muted small" style={{ margin: 0 }}>{rule.camera} Put the phone on its side (landscape) so it sees you from the side.</p>
      {practice && <p className="banner" style={{ margin: 0 }}>{practice}</p>}
      {minor && ex.difficulty === 'Hard' && <p className="banner" style={{ margin: 0 }}>{UNDER_18_NOTE}</p>}

      <div className="cam" style={{ position: 'relative', aspectRatio: '4 / 3', borderRadius: 'var(--r-md)', overflow: 'hidden', background: '#000' }}>
        <video ref={video} playsInline muted aria-label="Your camera preview"
          style={{ width: '100%', height: '100%', objectFit: 'cover', transform: mirrored ? 'scaleX(-1)' : 'none', display: stage === 'live' || stage === 'starting' ? 'block' : 'none' }} />
        <canvas ref={canvas} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        {stage === 'live' && (
          <div style={{ position: 'absolute', top: 12, left: 12, right: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div className="rep-count" aria-live="polite" aria-atomic="true">
              <strong style={{ fontSize: 48, lineHeight: 1 }}>{shown(live?.valid ?? 0)}</strong>
              <span className="small"> {hold ? 'held' : 'reps'}{live && live.count > live.valid ? ` · ${live.count - live.valid} not counted` : ''}</span>
            </div>
            <span className={`form-light ${level}`} role="status" aria-label={`Form: ${LEVEL_TEXT[level]}`}>
              <span className="dot" aria-hidden="true" />{LEVEL_TEXT[level]}
            </span>
          </div>
        )}
        {stage === 'live' && (
          <p role="status" className={hint ? 'cam-hint bad' : 'cam-hint'}>{hint ?? (live?.phase === 'waiting' ? (hold ? 'Get into position' : 'Get in the start position, arms straight') : 'Good form')}</p>
        )}
        {stage !== 'live' && stage !== 'starting' && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
            <p className="muted" style={{ margin: 0 }}>Camera is off. It turns on only when you tap Start.</p>
          </div>
        )}
      </div>

      <div className="row" style={{ gap: 8 }}>
        <button type="button" aria-pressed={prefs.sound} onClick={() => setPref({ sound: !prefs.sound })}>{prefs.sound ? 'Sound on' : 'Sound off'}</button>
        <button type="button" aria-pressed={prefs.voice} onClick={() => setPref({ voice: !prefs.voice })}>{prefs.voice ? 'Voice on' : 'Voice off'}</button>
        {stage !== 'live' && stage !== 'starting' && (
          <button type="button" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label={`Camera: ${facing === 'user' ? 'front' : 'back'}. Tap to switch.`}>
            {facing === 'user' ? 'Front camera' : 'Back camera'}
          </button>
        )}
      </div>

      {note && <p className={stage === 'error' ? 'banner err' : 'banner'} role={stage === 'error' ? 'alert' : 'status'} style={{ margin: 0 }}>{note}</p>}

      {stage === 'live'
        ? <button type="button" className="primary" onClick={() => finishRef.current()}>Finish set</button>
        : <button type="button" className="primary" onClick={start} disabled={stage === 'starting'}>{stage === 'starting' ? 'Starting…' : stage === 'done' ? 'Start another set' : 'Start'}</button>}

      {summary && (
        <section className="card stack" aria-labelledby="sum" aria-live="polite">
          <h3 id="sum" style={{ margin: 0 }}>{hold ? `${shown(summary.valid)} held with good form` : `${summary.valid} of ${summary.total} reps counted`}</h3>
          {summary.formPct !== null && <p className="muted" style={{ margin: 0 }}>Form {summary.formPct}%</p>}
          {summary.flagged.map((f) => <p key={f.rep} style={{ margin: 0 }}>{hold ? `Part ${f.rep}` : `Rep ${f.rep}`} not counted: {f.what}{f.fix ? `: ${f.fix}` : ''}</p>)}
          {summary.tips.slice(0, 3).map((t) => <p key={t.rep} className="muted small" style={{ margin: 0 }}>Rep {t.rep} counted. Tip: {t.tip}</p>)}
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
