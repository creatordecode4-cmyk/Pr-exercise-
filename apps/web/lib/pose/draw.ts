// Stick-figure skeleton over the camera preview, from referee frames (both sides of the body).
import { referee } from '@pr/core';

const BONES: [string, string][] = [
  ['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'foot_index'], ['ankle', 'foot_index'],
];
const ACROSS: [referee.Joint, referee.Joint][] = [['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip']];
const OK = '#ffc400', BAD = '#ff5470';

export function drawSkeleton(ctx: CanvasRenderingContext2D, frame: referee.Frame | null, aspect: number, mirrored: boolean, bad: readonly string[]) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  if (!frame) return;
  const at = referee.coverProject(aspect, w, h, mirrored);
  const seen = (j: referee.Joint) => { const l = frame.j[j]; return l && l[3] >= referee.MIN_VISIBILITY ? at(l[0], l[1]) : null; };
  const line = Math.max(3, w / 120);
  ctx.lineCap = 'round';
  const bone = (a: referee.Joint, b: referee.Joint, red: boolean) => {
    const p = seen(a), q = seen(b);
    if (!p || !q) return;
    ctx.strokeStyle = red ? BAD : OK; ctx.lineWidth = line;
    ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q); ctx.stroke();
  };
  for (const s of ['left', 'right'] as const) {
    for (const [a, b] of BONES) bone(`${s}_${a}` as referee.Joint, `${s}_${b}` as referee.Joint, bad.includes(a) && bad.includes(b));
  }
  for (const [a, b] of ACROSS) bone(a, b, false);
  for (const j of referee.REFEREE_JOINTS) {
    const p = seen(j);
    if (!p) continue;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p[0], p[1], line * 1.2, 0, Math.PI * 2); ctx.fill();
  }
}
