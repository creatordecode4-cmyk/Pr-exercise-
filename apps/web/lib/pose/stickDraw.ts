// Draws the stick figure (see stick.ts for the smoothing and fitting maths).
import { referee, web } from '@pr/core';
import type { Pt } from './stick';

const LIMBS: [string, string][] = [
  ['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'foot_index'],
];
const ACROSS: [referee.Joint, referee.Joint][] = [['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip']];
export const FORM_COLOR: Record<referee.FormLevel, string> = { good: web.camera.good, warn: web.camera.warn, bad: web.camera.bad };
const OUTLINE = 'rgba(8,6,20,.8)';


/**
 * Draws the figure. `project` maps referee points to canvas px. `scale` = a body length in px, so limbs stay in
 * proportion on any screen. `bad` = body parts with an active fault (drawn red).
 */
export function drawStick(
  ctx: CanvasRenderingContext2D, pts: Map<referee.Joint, Pt>, project: (x: number, y: number) => Pt,
  level: referee.FormLevel, bad: readonly string[], scale: number,
) {
  const at = (j: referee.Joint) => { const p = pts.get(j); return p ? project(p[0], p[1]) : null; };
  const width = Math.max(6, scale * 0.045);
  const main = FORM_COLOR[level];
  const segs: { a: Pt; b: Pt; c: string }[] = [];
  for (const s of ['left', 'right'] as const) {
    for (const [x, y] of LIMBS) {
      const a = at(`${s}_${x}` as referee.Joint), b = at(`${s}_${y}` as referee.Joint);
      if (a && b) segs.push({ a, b, c: bad.includes(x) && bad.includes(y) ? FORM_COLOR.bad : main });
    }
  }
  for (const [x, y] of ACROSS) { const a = at(x), b = at(y); if (a && b) segs.push({ a, b, c: main }); }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const pass of [0, 1]) {
    for (const s of segs) {
      ctx.strokeStyle = pass ? s.c : OUTLINE;
      ctx.lineWidth = pass ? width : width + 5;
      ctx.beginPath(); ctx.moveTo(...s.a); ctx.lineTo(...s.b); ctx.stroke();
    }
  }
  // Joints: round, white centre ringed in the form colour.
  for (const j of referee.REFEREE_JOINTS) {
    if (j === 'nose' || j.endsWith('heel')) continue;
    const p = at(j);
    if (!p) continue;
    const r = width * 0.75;
    ctx.fillStyle = OUTLINE; ctx.beginPath(); ctx.arc(p[0], p[1], r + 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, Math.PI * 2); ctx.fill();
  }
  // Head: a ring at the nose, sized from the body.
  const nose = at('nose');
  if (nose) {
    const r = Math.max(width * 1.6, scale * 0.07);
    ctx.lineWidth = width + 5; ctx.strokeStyle = OUTLINE; ctx.beginPath(); ctx.arc(nose[0], nose[1], r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = width; ctx.strokeStyle = main; ctx.beginPath(); ctx.arc(nose[0], nose[1], r, 0, Math.PI * 2); ctx.stroke();
  }
}

