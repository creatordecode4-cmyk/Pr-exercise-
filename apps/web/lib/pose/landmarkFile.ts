// "Save landmarks" (More menu): the whole set's per-frame pose landmarks and 3D world landmarks as one small JSON
// file in this phone's downloads, for tuning the referee on real sets later. No video, no pictures, nothing
// uploaded: the file is made in this tab and handed to the browser as a download.
import type { referee } from '@pr/core';

/** Frames kept: about 10 minutes at 30 fps. Older frames are dropped first. */
export const MAX_LANDMARK_FRAMES = 18000;

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Keeps the frames of one set (from Start), capped. */
export function createLandmarkRecorder(max = MAX_LANDMARK_FRAMES) {
  let frames: referee.Frame[] = [];
  let dropped = 0;
  return {
    get size() { return frames.length; },
    get dropped() { return dropped; },
    push(f: referee.Frame) {
      frames.push(f);
      if (frames.length > max) { frames.shift(); dropped++; }
    },
    clear() { frames = []; dropped = 0; },
    frames: () => frames,
  };
}

export type LandmarkMeta = {
  exercise: string; aspect: number; savedAt: Date; note?: string;
  /**
   * Per-rep cues, logged for tuning and never judged: weak knee cues (push-ups in the close / upper-body view) and
   * pull-up / dip signals (peak progress, nose and shoulder height against the bar, elbow angles, swing).
   */
  cues?: readonly referee.RepCues[];
  /** Pull-ups and dips: the counter's per-frame trace (signals and state) of the last few hundred frames. */
  trace?: readonly referee.TraceRow[] | null;
  /**
   * The lighting check's samples (every ~500 ms): person / background luminance, contrast, backlit / dark (raw and
   * after hysteresis) and whether the frame went to the model shadow-lifted.
   */
  light?: readonly LightLog[];
  /**
   * What `npm run replay` needs to judge the frames exactly as the app did (format 2): the options, the referee version
   * and build commit, when the session was created (3-2-1) and went live ("Go"), the "I'm hanging" presses, and the
   * live session's own decision log and totals. Times here are absolute (performance.now), like the frames.
   */
  session?: {
    options: referee.JudgeOptions; version: string; commit: string; warmFrom: number | null; liveFrom: number | null;
    events: readonly referee.ReplayEvent[]; decisions?: readonly referee.Decision[]; counted?: number; attempts?: number;
    /** Phone tilt from the motion sensor, degrees up from level (null = none). Logged only. */
    sensorPitch?: number | null;
  } | null;
};

export type LightLog = referee.LightSample & { t: number; on: { backlit: boolean; dark: boolean }; lift: boolean };

/**
 * The file's JSON text. Picture points: [x, y, z, confidence] with x in 0..aspect and y in 0..1 (1 = image height,
 * y down). World points: metres, origin between the hips, camera axes. 4 decimals. Times in ms from the first frame.
 */
export function landmarkFile(frames: readonly referee.Frame[], meta: LandmarkMeta, dropped = 0): string {
  const t0 = frames[0]?.t ?? 0;
  const round = <T extends readonly number[]>(v: T) => v.map(r4);
  return JSON.stringify({
    app: 'PR Exercise camera referee',
    format: 2,
    exercise: meta.exercise,
    aspect: r4(meta.aspect),
    savedAt: meta.savedAt.toISOString(),
    note: meta.note ?? 'Landmarks only: no video or pictures. Saved on this device, not uploaded.',
    droppedOldFrames: dropped,
    // One entry per rep: knee cues (push-ups without the legs in view) or pull-up / dip signals, for tuning later.
    cues: meta.cues ?? [],
    ...(meta.trace?.length ? { trace: meta.trace } : {}),
    ...(meta.light?.length ? { light: meta.light.map((l) => ({ ...l, t: Math.round(l.t - t0) })) } : {}),
    ...(meta.session ? { session: sessionInfo(meta, t0) } : {}),
    frames: frames.map((f) => ({
      t: Math.round(f.t - t0),
      j: Object.fromEntries(Object.entries(f.j).map(([k, v]) => [k, round(v!)])),
      ...(f.w ? { w: Object.fromEntries(Object.entries(f.w).map(([k, v]) => [k, round(v!)])) } : {}),
    })),
  });
}

function sessionInfo(meta: LandmarkMeta, t0: number): referee.SessionInfo {
  const s = meta.session!;
  const rel = (t: number | null) => (t === null ? null : Math.round(t - t0));
  return {
    exercise: meta.exercise, aspect: r4(meta.aspect), options: s.options, version: s.version, commit: s.commit,
    warmFrom: rel(s.warmFrom), liveFrom: rel(s.liveFrom), events: s.events.map((e) => ({ ...e, t: Math.round(e.t - t0) })),
    ...(s.decisions ? { decisions: [...s.decisions] } : {}),
    ...(s.counted !== undefined ? { counted: s.counted, attempts: s.attempts } : {}),
    ...(s.sensorPitch !== undefined ? { sensorPitch: s.sensorPitch } : {}),
  };
}

export const landmarkFileName = (exercise: string, when: Date) =>
  `pr-landmarks-${exercise.replace(/[^a-z0-9_-]/gi, '_')}-${when.toISOString().replace(/[:.]/g, '-')}.json`;

/** Hands the file to the browser as a download (the phone's downloads folder). */
export function downloadText(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
