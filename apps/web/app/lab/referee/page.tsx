'use client';
// PROTOTYPE (Phase 5 planning): web camera referee, push-ups only. Hidden route, not linked from the app.
// The camera starts only when the user taps Start. Frames go to the pose model in this tab; nothing is uploaded
// and nothing is saved. Counting and form rules are the phone app's shared referee (packages/core/referee).
import { referee } from '@pr/core';
import { useEffect, useRef, useState } from 'react';
import { Shell } from '../../../components/Shell';
import { drawSkeleton } from '../../../lib/pose/draw';
import { detect, loadPose, type Pose } from '../../../lib/pose/landmarker';
import { cameraError } from '../../../lib/pose/names';

const EX = referee.pushup;
type Stage = 'idle' | 'starting' | 'live' | 'done' | 'error';
/** How long a per-rep message ("Go lower…") stays up after the rep. */
const REP_HINT_MS = 2500;

function Lab() {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<{ stream: MediaStream; pose: Pose | null; stop: boolean } | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [note, setNote] = useState<string | null>(null);
  const [live, setLive] = useState<referee.Live | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const [delegate, setDelegate] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [summary, setSummary] = useState<ReturnType<typeof referee.summarize> | null>(null);

  const stop = (finished: boolean, session?: ReturnType<typeof referee.createSession>) => {
    const r = run.current;
    if (!r) return;
    r.stop = true;
    r.stream.getTracks().forEach((t) => t.stop()); // camera light goes off
    r.pose?.landmarker.close();
    run.current = null;
    if (video.current) video.current.srcObject = null;
    if (finished && session) { setSummary(referee.summarize(session.finish())); setStage('done'); }
  };

  useEffect(() => {
    const away = () => { if (document.hidden) stop(false); if (document.hidden) setStage((s) => (s === 'live' || s === 'starting' ? 'idle' : s)); };
    document.addEventListener('visibilitychange', away);
    return () => { document.removeEventListener('visibilitychange', away); stop(false); };
  }, []);

  const start = async () => {
    setNote(null); setSummary(null); setLive(null); setHint(null); setFps(null);
    if (!window.isSecureContext) { setNote(cameraError(null, false)); setStage('error'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setNote(cameraError({ name: 'NoMediaDevices' }, true)); setStage('error'); return; }
    setStage('starting');
    let stream: MediaStream;
    try {
      // The browser asks for permission here, the first time. Front camera, no microphone.
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    } catch (e) {
      setNote(cameraError(e, true)); setStage('error'); return;
    }
    const r = { stream, pose: null as Pose | null, stop: false };
    run.current = r;
    const v = video.current!;
    v.srcObject = stream;
    await v.play().catch(() => {});
    setNote('Loading the referee model (about 10 MB the first time)…');
    try { r.pose = await loadPose(); } catch {
      stop(false); setNote('The referee model did not load. Check your connection and tap Start again.'); setStage('error'); return;
    }
    if (r.stop) { r.pose.landmarker.close(); return; }
    setDelegate(r.pose.delegate); setNote(null); setStage('live');

    const aspect = v.videoWidth / v.videoHeight;
    const session = referee.createSession(EX, aspect);
    const ctx = canvas.current!.getContext('2d')!;
    const times: number[] = [];
    let lastRep: referee.RepEvent | null = null, lastRepAt = 0, lastUi = 0, lastT = 0;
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
        drawSkeleton(ctx, frame, aspect, true, state.badParts);
        times.push(now);
        while (times[0] < now - 1000) times.shift();
        if (state.lastRep && state.lastRep !== lastRep) { lastRep = state.lastRep; lastRepAt = now; }
        if (now - lastUi > 100) { // React updates at most 10 times a second; the skeleton draws every frame
          lastUi = now;
          setLive(state); setFps(times.length);
          setHint(state.banner ?? (lastRep?.reason && now - lastRepAt < REP_HINT_MS ? lastRep.reason : null));
        }
      }
      if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
    };
    loop();
    finishRef.current = () => stop(true, session);
  };
  const finishRef = useRef<() => void>(() => {});

  return (
    <div className="stack" style={{ gap: 'var(--s-lg)', maxWidth: 720 }}>
      <div className="stack" style={{ gap: 4 }}>
        <span className="label">Prototype · not saved</span>
        <h1 style={{ margin: 0 }}>Referee <em className="serif">lab</em></h1>
        <p className="muted small" style={{ margin: 0 }}>
          Push-ups. Put the phone on the floor about 2 m away, on its side (landscape), so it sees you from the side with your whole body in view.
        </p>
      </div>

      <div className="cam" style={{ position: 'relative', aspectRatio: '4 / 3', borderRadius: 'var(--r-md)', overflow: 'hidden', background: '#000' }}>
        <video ref={video} playsInline muted aria-label="Your camera preview"
          style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)', display: stage === 'live' || stage === 'starting' ? 'block' : 'none' }} />
        <canvas ref={canvas} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        {stage === 'live' && (
          <div style={{ position: 'absolute', top: 12, left: 12, right: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div className="rep-count" aria-live="polite" aria-atomic="true">
              <strong style={{ fontSize: 48, lineHeight: 1 }}>{live?.valid ?? 0}</strong>
              <span className="small"> reps{live && live.count > live.valid ? ` · ${live.count - live.valid} not counted` : ''}</span>
            </div>
            <span className="small muted" style={{ background: 'rgba(0,0,0,.55)', padding: '4px 8px', borderRadius: 8 }}>{fps ?? '–'} fps · {delegate}</span>
          </div>
        )}
        {stage === 'live' && (
          <p role="status" className={hint ? 'cam-hint bad' : 'cam-hint'}>{hint ?? (live?.phase === 'waiting' ? 'Get in the top position, arms straight' : 'Good form')}</p>
        )}
        {stage !== 'live' && stage !== 'starting' && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
            <p className="muted" style={{ margin: 0 }}>Camera is off. It turns on only when you tap Start.</p>
          </div>
        )}
      </div>

      {note && <p className={stage === 'error' ? 'banner err' : 'banner'} role={stage === 'error' ? 'alert' : 'status'} style={{ margin: 0 }}>{note}</p>}

      {stage === 'live'
        ? <button type="button" className="primary" onClick={() => finishRef.current()}>Stop</button>
        : <button type="button" className="primary" onClick={start} disabled={stage === 'starting'}>{stage === 'starting' ? 'Starting…' : stage === 'done' ? 'Start again' : 'Start'}</button>}

      {summary && (
        <section className="card stack" aria-labelledby="sum">
          <h2 id="sum" style={{ margin: 0 }}>{summary.valid} of {summary.total} reps counted</h2>
          {summary.formPct !== null && <p className="muted" style={{ margin: 0 }}>Form {summary.formPct}%</p>}
          {summary.flagged.map((f) => <p key={f.rep} style={{ margin: 0 }}>Rep {f.rep}: {f.what}{f.fix ? `: ${f.fix}` : ''}</p>)}
          {summary.warning && <p className="banner err" style={{ margin: 0 }}>{summary.warning}</p>}
          <p className="muted small" style={{ margin: 0 }}>Prototype: this set was not saved.</p>
        </section>
      )}

      <p className="muted small" style={{ margin: 0 }}>
        Privacy: the video stays on this device. The pose model runs inside your browser, and this prototype uploads and saves nothing.
      </p>
    </div>
  );
}

export default function Page() { return <Shell><Lab /></Shell>; }
