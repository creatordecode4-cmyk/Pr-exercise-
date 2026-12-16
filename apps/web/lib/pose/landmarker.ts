// On-device pose model for the web (MediaPipe Pose Landmarker, BlazePose GHUM).
// Loaded only when the user taps Start, from our own site (/pose/, see scripts/pose-assets.mjs).
// Video frames go to the model in this tab and nowhere else; only the 33 landmark points come out.
//
// Stronger tracking than a single "lite" pass:
//  - the FULL model by default; if this phone runs it too slowly (measured), it switches to LITE by itself;
//  - GPU (WebGL) first, CPU if the browser refuses it;
//  - lower detection / presence / tracking thresholds, so a lying body is not dropped;
//  - a lying body is also tried with the picture turned 90° each way (rotate.ts), keeping the best turn;
//  - the points are cleaned over time (track.ts) before the referee sees them.
import type { PoseLandmarker, PoseLandmarkerResult } from '@mediapipe/tasks-vision';
import { referee } from '@pr/core';
import { BLAZEPOSE_NAMES, flatten } from './names';
import { createRotationChooser, keyScore, looksHorizontal, ROTATIONS, rotatedSize, unrotate, unrotateWorld, type Mark, type Rot } from './rotate';
import { createLandmarkFilter, type Tracked } from './track';

export type Tier = 'full' | 'lite';
type Delegate = 'GPU' | 'CPU';

const MODEL_FILE: Record<Tier, string> = { full: '/pose/pose_landmarker_full.task', lite: '/pose/pose_landmarker_lite.task' };

/** MediaPipe's defaults are 0.5. Lower keeps a lying, side-on body that the model is less sure about. */
export const THRESHOLDS = { minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3, minTrackingConfidence: 0.3 } as const;

/** FULL is kept when one frame (turn + model) takes at most this long on average: about 18 fps or better. ms. */
export const SLOW_FRAME_MS = 55;
/** The first frames are slow everywhere (GPU warm-up), so timing starts after these… */
const WARMUP_FRAMES = 10;
/** …and is judged over this many frames. */
const TIMED_FRAMES = 40;
/** A turned picture is drawn with its long side at most this many px: plenty for the model (it reads ~256 px). */
const TURNED_MAX_PX = 640;

export type PoseStats = {
  tier: Tier; delegate: Delegate; rotation: Rot; frameMs: number; switching: boolean;
  /** The last frame went to the model shadow-lifted (backlit / dark). */
  lifted: boolean;
  /** The landmark filter's low-light mode (silhouette confidence accepted). */
  low: boolean;
};

/**
 * `lift`: give the model a shadow-lifted copy of the frame (gamma + light contrast, core config SUPPORT.LIGHT), never
 * the preview. The caller turns it on only when the lighting check says backlit / dark (or ?lift=1 forces it).
 */
export type DetectOptions = { lift?: boolean };

export type DetectResult = {
  /** For the referee (cleaned points). `j` is empty when nobody is seen. */
  frame: referee.Frame;
  /** Cleaned points with what was filled in, and the raw confidence for the quality dots. */
  tracked: Tracked;
};

export type Pose = {
  detect(video: HTMLVideoElement, t: number, opts?: DetectOptions): DetectResult;
  /** Lighting of the current video frame (a SAMPLE_PX wide grey copy), the person's box from `frame`. */
  lightSample(video: HTMLVideoElement, frame: referee.Frame | null): referee.LightSample | null;
  /** Backlit / dark (from the lighting check): the landmark filter accepts silhouette confidence. */
  setLowLight(on: boolean): void;
  readonly stats: PoseStats;
  close(): void;
};

type Models = { main: PoseLandmarker; probe: PoseLandmarker; tier: Tier; delegate: Delegate };

async function loadModels(tier: Tier): Promise<Models> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const files = await FilesetResolver.forVisionTasks('/pose');
  const make = (delegate: Delegate, runningMode: 'VIDEO' | 'IMAGE') => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL_FILE[tier], delegate },
    runningMode,
    numPoses: 1, // one person: a second body in view is a pose jump for the anti-cheat, not a second athlete
    ...THRESHOLDS,
  });
  // `main` follows the body frame to frame (VIDEO mode keeps a tracking box). `probe` looks at single turned
  // pictures to compare turns fairly (IMAGE mode, no history), so it never disturbs main's tracking.
  const pair = async (delegate: Delegate): Promise<Models> => {
    const main = await make(delegate, 'VIDEO');
    try { return { main, probe: await make(delegate, 'IMAGE'), tier, delegate }; } catch (e) { main.close(); throw e; }
  };
  // GPU (WebGL) is several times faster on phones; some browsers refuse it, so fall back to CPU.
  try { return await pair('GPU'); } catch { return await pair('CPU'); }
}

const toMarks = (res: PoseLandmarkerResult, rot: Rot, aspect: number): Mark[] | null => {
  const m = res.landmarks[0];
  if (!m) return null;
  return m.map((p) => unrotate({ x: p.x, y: p.y, z: p.z, visibility: p.visibility ?? 0 }, rot, aspect));
};

/**
 * The model's 3D world landmarks (metres, hips at 0), turned back to the original camera's axes, keyed by referee
 * joint name. They let the referee judge a push-up from any camera angle (front view included). null = none.
 */
const toWorld = (res: PoseLandmarkerResult, rot: Rot, t: number): referee.Frame['w'] | undefined => {
  const m = res.worldLandmarks?.[0];
  if (!m) return undefined;
  const flat = flatten(m.map((p) => ({ ...unrotateWorld({ x: p.x, y: p.y, z: p.z }, rot), visibility: 1 })));
  const j = referee.fromFlat(flat, BLAZEPOSE_NAMES, 1, t, referee.FACE_JOINTS).j;
  const w: NonNullable<referee.Frame['w']> = {};
  for (const [k, v] of Object.entries(j)) if (v) w[k as referee.Joint] = [v[0], v[1], v[2]];
  return w;
};

/** Loads FULL (LITE if FULL will not load). The slow-phone switch to LITE happens later, while running. */
export async function loadPose(): Promise<Pose> {
  let models: Models;
  try { models = await loadModels('full'); } catch { models = await loadModels('lite'); }

  const chooser = createRotationChooser();
  let aspect = 4 / 3;
  let lowLight = false, lastLifted = false;
  const filter = createLandmarkFilter(() => aspect, { light: () => lowLight, seen: referee.SUPPORT.TRACK.RELAX_VIS_DROP, min: referee.SUPPORT.TRACK.LOW_VIS_MIN });
  const lut = referee.liftTable();
  let liftCanvas: HTMLCanvasElement | null = null, sampleCanvas: HTMLCanvasElement | null = null;
  /** A shadow-lifted copy of `src` (at most TURNED_MAX_PX on its long side), for the model only. */
  const lifted = (src: HTMLVideoElement | HTMLCanvasElement): HTMLCanvasElement => {
    const sw = src instanceof HTMLVideoElement ? src.videoWidth : src.width, sh = src instanceof HTMLVideoElement ? src.videoHeight : src.height;
    const k = Math.min(1, TURNED_MAX_PX / Math.max(sw, sh, 1));
    const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
    liftCanvas ??= document.createElement('canvas');
    if (liftCanvas.width !== w || liftCanvas.height !== h) { liftCanvas.width = w; liftCanvas.height = h; }
    const g = liftCanvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(src, 0, 0, w, h);
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
    g.putImageData(img, 0, 0);
    return liftCanvas;
  };
  const canvases = new Map<Rot, HTMLCanvasElement>();
  let probeQueue: Rot[] = [];
  let probeScores: Partial<Record<Rot, number>> = {};
  let frameNo = 0, timedMs = 0, timedN = 0, avgMs = 0, judged = false;
  let switching: Promise<void> | null = null;
  let closed = false;

  /** The video frame turned by `rot`, drawn into a reused canvas (or the video itself for no turn). */
  const picture = (video: HTMLVideoElement, rot: Rot): HTMLVideoElement | HTMLCanvasElement => {
    if (rot === 0) return video;
    const vw = video.videoWidth, vh = video.videoHeight;
    const k = Math.min(1, TURNED_MAX_PX / Math.max(vw, vh));
    const [cw, ch] = rotatedSize(Math.round(vw * k), Math.round(vh * k), rot);
    let c = canvases.get(rot);
    if (!c) { c = document.createElement('canvas'); canvases.set(rot, c); }
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    // Clockwise: (X, Y) -> (H - Y, X). Anticlockwise: (X, Y) -> (Y, W - X). Same maths as rotate.ts.
    if (rot === 90) { g.translate(cw, 0); g.rotate(Math.PI / 2); } else { g.translate(0, ch); g.rotate(-Math.PI / 2); }
    g.drawImage(video, 0, 0, ch, cw); // drawn at the turned canvas's swapped size (the unturned picture, scaled)
    return c;
  };

  const switchToLite = () => {
    switching = loadModels('lite').then((lite) => {
      if (closed) { lite.main.close(); lite.probe.close(); return; }
      const old = models;
      models = lite;
      old.main.close(); old.probe.close();
    }).catch(() => { /* keep FULL: slow is better than nothing */ }).finally(() => { switching = null; });
  };

  return {
    detect(video, t, opts = {}) {
      aspect = video.videoWidth / video.videoHeight || aspect;
      const rot = chooser.current;
      const start = performance.now();
      const turned = picture(video, rot);
      const input = opts.lift ? lifted(turned) : turned;
      lastLifted = !!opts.lift;
      const res = models.main.detectForVideo(input, t);
      const marks = toMarks(res, rot, aspect);
      const took = performance.now() - start;

      // Speed check, once: FULL too slow on this phone -> LITE.
      frameNo++;
      if (!judged && frameNo > WARMUP_FRAMES) {
        timedMs += took; timedN++;
        if (timedN >= TIMED_FRAMES) {
          judged = true;
          avgMs = timedMs / timedN;
          if (avgMs > SLOW_FRAME_MS && models.tier === 'full') switchToLite();
        }
      } else if (judged) avgMs += 0.05 * (took - avgMs);

      // Turn check: one turned picture per frame, so a check never stalls a single frame by 3 model runs.
      const score = keyScore(marks);
      if (!probeQueue.length && chooser.tick(score, looksHorizontal(marks, aspect))) { probeQueue = [...ROTATIONS]; probeScores = {}; }
      const r = probeQueue.shift();
      if (r !== undefined) {
        try { probeScores[r] = keyScore(toMarks(models.probe.detect(r === rot ? input : opts.lift ? lifted(picture(video, r)) : picture(video, r)), r, aspect)); }
        catch { probeScores[r] = 0; }
        if (!probeQueue.length) chooser.decide(probeScores);
      }

      const tracked = filter.push(marks, t);
      const frame: referee.Frame = tracked.marks ? referee.fromFlat(flatten(tracked.marks), BLAZEPOSE_NAMES, aspect, t, referee.FACE_JOINTS) : { t, j: {} }; // eyes: close mode
      // World points only for a body the model really sees this frame (not one held over a pose jump).
      if (tracked.marks && marks && !tracked.holdingJump) {
        const w = toWorld(res, rot, t);
        if (w) frame.w = w;
      }
      return { frame, tracked };
    },
    get stats() {
      return { tier: models.tier, delegate: models.delegate, rotation: chooser.current, frameMs: Math.round(avgMs), switching: switching !== null, lifted: lastLifted, low: filter.low };
    },
    lightSample(video, frame) {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) return null;
      const w = referee.SUPPORT.LIGHT.SAMPLE_PX, h = Math.max(1, Math.round((w * vh) / vw));
      sampleCanvas ??= document.createElement('canvas');
      if (sampleCanvas.width !== w || sampleCanvas.height !== h) { sampleCanvas.width = w; sampleCanvas.height = h; }
      const g = sampleCanvas.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(video, 0, 0, w, h);
      const grey = referee.toGrey(g.getImageData(0, 0, w, h).data);
      return referee.measureLight(grey, w, h, frame ? referee.bodyBox(frame, vw / vh) : null);
    },
    setLowLight(on) { lowLight = on; },
    close() { closed = true; models.main.close(); models.probe.close(); },
  };
}
