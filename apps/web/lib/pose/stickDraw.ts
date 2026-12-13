// Draws the stick figure (see stick.ts for the smoothing and fitting maths).
import { referee, web } from '@pr/core';
import { JOINT_LABELS } from './quality';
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


/** "Show body part names": a small label next to each drawn joint (person's left/right, not the screen's). */
export function drawLabels(ctx: CanvasRenderingContext2D, pts: Map<referee.Joint, Pt>, project: (x: number, y: number) => Pt, scale: number) {
  const size = Math.round(Math.max(11 * devicePixelRatio, Math.min(16 * devicePixelRatio, scale * 0.035)));
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  const pad = size * 0.35, gap = size * 0.9;
  const placed: [number, number, number, number][] = []; // label boxes so far: side-on, left and right joints overlap
  const hits = (x: number, y: number, w: number) => placed.some(([a, b, c, d]) => x < c && x + w > a && y < d && y + size > b);
  for (const [j, text] of Object.entries(JOINT_LABELS)) {
    const p = pts.get(j as referee.Joint);
    if (!p) continue;
    const [x, y0] = project(p[0], p[1]);
    const w = ctx.measureText(text).width;
    let y = y0;
    for (let k = 0; k < 4 && hits(x + gap - pad, y - size / 2 - pad, w + 2 * pad); k++) y += size + 2 * pad + 2;
    placed.push([x + gap - pad, y - size / 2 - pad, x + gap + w + pad, y + size / 2 + pad]);
    ctx.fillStyle = 'rgba(8,6,20,.8)';
    ctx.beginPath(); ctx.roundRect(x + gap - pad, y - size / 2 - pad, w + 2 * pad, size + 2 * pad, size * 0.4); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(text, x + gap, y);
  }
}
