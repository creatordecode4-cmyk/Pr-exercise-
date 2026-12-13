// Stick-figure skeleton over the camera preview, from referee frames (both sides of the body).
// Readable in daylight: every bone and joint has a dark outline under it. Bone colour follows the form light
// (mint = good, amber = warning); parts with an active fault are red.
import { color, referee } from '@pr/core';

const BONES: [string, string][] = [
  ['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'foot_index'], ['ankle', 'foot_index'],
];
const ACROSS: [referee.Joint, referee.Joint][] = [['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip']];
const LEVEL_COLOR: Record<referee.FormLevel, string> = { good: color.mint, warn: color.accent, bad: color.accent };
const OUTLINE = 'rgba(0,0,0,.75)';

export function drawSkeleton(
  ctx: CanvasRenderingContext2D, frame: referee.Frame | null, aspect: number, mirrored: boolean,
  bad: readonly string[], level: referee.FormLevel = 'good',
) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  if (!frame) return;
  const at = referee.coverProject(aspect, w, h, mirrored);
  const seen = (j: referee.Joint) => { const l = frame.j[j]; return l && l[3] >= referee.MIN_VISIBILITY ? at(l[0], l[1]) : null; };
  const line = Math.max(4, w / 110);
  ctx.lineCap = 'round';
  const segs: { p: [number, number]; q: [number, number]; c: string }[] = [];
  const bone = (a: referee.Joint, b: referee.Joint, red: boolean) => {
    const p = seen(a), q = seen(b);
    if (p && q) segs.push({ p, q, c: red ? color.red : LEVEL_COLOR[level] });
  };
  for (const s of ['left', 'right'] as const) {
    for (const [a, b] of BONES) bone(`${s}_${a}` as referee.Joint, `${s}_${b}` as referee.Joint, bad.includes(a) && bad.includes(b));
  }
  for (const [a, b] of ACROSS) bone(a, b, false);
  // Outline pass first, then colour on top.
  for (const pass of [0, 1]) {
    for (const s of segs) {
      ctx.strokeStyle = pass ? s.c : OUTLINE;
      ctx.lineWidth = pass ? line : line + 4;
      ctx.beginPath(); ctx.moveTo(...s.p); ctx.lineTo(...s.q); ctx.stroke();
    }
  }
  for (const j of referee.REFEREE_JOINTS) {
    const p = seen(j);
    if (!p) continue;
    ctx.fillStyle = OUTLINE; ctx.beginPath(); ctx.arc(p[0], p[1], line * 1.25 + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p[0], p[1], line * 1.25, 0, Math.PI * 2); ctx.fill();
  }
}
