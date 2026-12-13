// "Save test frames": only when the user taps the button, a few camera pictures with the skeleton and the
// tracking numbers drawn on are saved to this phone's downloads, to see what the model saw. Nothing is uploaded:
// the picture is made in this tab and handed to the browser as a download.
import { referee } from '@pr/core';
import type { PoseStats } from './landmarker';
import { partQuality } from './quality';
import type { Pt } from './stick';
import { drawLabels, drawStick } from './stickDraw';

export const TEST_FRAMES = 5;
/** Time between the saved pictures, so they show a bit of movement. ms. */
export const TEST_FRAME_GAP_MS = 400;
/** Longest side of a saved picture, px. */
const MAX_PX = 1280;

export type TestFrameInfo = { stats: PoseStats; fps: number; conf: readonly number[]; n: number };

/** The text written in the corner of a saved picture. Exported for tests. */
export function testFrameLines(info: TestFrameInfo, when: Date): string[] {
  const s = info.stats;
  return [
    `PR Exercise pose test ${info.n}/${TEST_FRAMES} · ${when.toISOString()}`,
    `model ${s.tier} · ${s.delegate} · turn ${s.rotation}° · ${s.frameMs} ms/frame · ${info.fps} fps`,
    partQuality(info.conf).map((p) => `${p.label} ${p.value.toFixed(2)}`).join(' · '),
  ];
}

export async function saveTestFrame(
  video: HTMLVideoElement, pts: Map<referee.Joint, Pt>, mirrored: boolean,
  level: referee.FormLevel, bad: readonly string[], info: TestFrameInfo,
): Promise<void> {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) throw new Error('no video');
  const k = Math.min(1, MAX_PX / Math.max(vw, vh));
  const w = Math.round(vw * k), h = Math.round(vh * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  // The picture as the user sees it (the front camera is shown mirrored).
  if (mirrored) { g.translate(w, 0); g.scale(-1, 1); }
  g.drawImage(video, 0, 0, w, h);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const at = referee.coverProject(vw / vh, w, h, mirrored);
  const len = bodyLengthPx(pts, at);
  drawStick(g, pts, at, level, bad, len);
  drawLabels(g, pts, at, len);
  // Numbers, top left, on a dark box.
  const lines = testFrameLines(info, new Date());
  const size = Math.max(12, Math.round(h / 40));
  g.font = `600 ${size}px system-ui, sans-serif`;
  g.textBaseline = 'top';
  const boxW = Math.min(w - 16, Math.max(...lines.map((l) => g.measureText(l).width)) + 16);
  g.fillStyle = 'rgba(0,0,0,.72)';
  g.fillRect(8, 8, boxW, lines.length * size * 1.35 + 12);
  g.fillStyle = '#fff';
  lines.forEach((l, i) => g.fillText(l, 16, 14 + i * size * 1.35, w - 32));

  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
  if (!blob) throw new Error('no picture');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pr-pose-test-${Date.now()}-${info.n}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Body length in px (shoulder to ankle), for sizing the figure; a fallback when the body is not seen. */
function bodyLengthPx(pts: Map<referee.Joint, Pt>, at: (x: number, y: number) => Pt): number {
  const s = pts.get('left_shoulder') ?? pts.get('right_shoulder'), a = pts.get('left_ankle') ?? pts.get('right_ankle');
  if (!s || !a) return 300;
  const [p, q] = [at(s[0], s[1]), at(a[0], a[1])];
  return Math.hypot(p[0] - q[0], p[1] - q[1]) || 300;
}
