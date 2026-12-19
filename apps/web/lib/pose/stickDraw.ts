// Draws the stick figure (see stick.ts for the smoothing and fitting maths).
import { referee, webCamera } from '@pr/core';
import { JOINT_LABELS } from './quality';
import type { Pt } from './stick';

const LIMBS: [string, string][] = [
  ['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'foot_index'],
];
const ACROSS: [referee.Joint, referee.Joint][] = [['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip']];
export const FORM_COLOR: Record<referee.FormLevel, string> = { good: webCamera.good, warn: webCamera.warn, bad: webCamera.bad };
/** A soft dark edge so the thin lines still read on a bright video. */
const OUTLINE = 'rgba(8,6,20,.45)';
/** Lines and head are drawn a little see-through, so the video under them stays visible. */
const LINE_ALPHA = 0.85;
/** Ghost (unsure) limbs: fainter and dashed, so nobody mistakes them for a seen joint. */
const GHOST_ALPHA = 0.5;


/**
 * Draws the figure. `project` maps referee points to canvas px. `scale` = a body length in px, so limbs stay in
 * proportion on any screen. `bad` = body parts with an active fault (drawn red). `alpha` = how opaque each joint is
 * (stickAlphas): a less sure joint and its limbs are drawn fainter. Missing = fully opaque.
 * `ghost` = joints drawn as thin dashed "ghost" lines (the overlay still has them but they are unsure; no dot);
 * `fade` = opacity of the whole figure (the overlay fading out after the pose was lost).
 */
export function drawStick(
  ctx: CanvasRenderingContext2D, pts: Map<referee.Joint, Pt>, project: (x: number, y: number) => Pt,
  level: referee.FormLevel, bad: readonly string[], scale: number, alpha?: Map<referee.Joint, number>,
  look: { ghost?: ReadonlySet<referee.Joint>; fade?: number } = {},
) {
  const fade = Math.max(0, Math.min(1, look.fade ?? 1));
  if (fade === 0) return;
  const isGhost = (j: referee.Joint) => look.ghost?.has(j) ?? false;
  const at = (j: referee.Joint) => { const p = pts.get(j); return p ? project(p[0], p[1]) : null; };
  const op = (j: referee.Joint) => alpha?.get(j) ?? 1;
  const width = Math.min(10, Math.max(3, scale * 0.014));
  const main = FORM_COLOR[level];
  const segs: { a: Pt; b: Pt; c: string; o: number; g: boolean }[] = [];
  for (const s of ['left', 'right'] as const) {
    for (const [x, y] of LIMBS) {
      const ja = `${s}_${x}` as referee.Joint, jb = `${s}_${y}` as referee.Joint;
      const a = at(ja), b = at(jb);
      if (a && b) segs.push({ a, b, c: bad.includes(x) && bad.includes(y) ? FORM_COLOR.bad : main, o: Math.min(op(ja), op(jb)), g: isGhost(ja) || isGhost(jb) });
    }
  }
  for (const [x, y] of ACROSS) { const a = at(x), b = at(y); if (a && b) segs.push({ a, b, c: main, o: Math.min(op(x), op(y)), g: isGhost(x) || isGhost(y) }); }
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const pass of [0, 1]) {
    for (const s of segs) {
      ctx.globalAlpha = fade * s.o * (pass ? LINE_ALPHA : 1) * (s.g ? GHOST_ALPHA : 1);
      ctx.strokeStyle = pass ? s.c : OUTLINE;
      ctx.lineWidth = (pass ? width : width + 3) * (s.g ? 0.6 : 1);
      ctx.setLineDash(s.g ? [width * 1.5, width * 1.5] : []);
      ctx.beginPath(); ctx.moveTo(...s.a); ctx.lineTo(...s.b); ctx.stroke();
    }
  }
  // Joints: small white dots with a soft edge.
  for (const j of referee.REFEREE_JOINTS) {
    if (j === 'nose' || j.endsWith('heel')) continue;
    const p = at(j);
    if (!p || isGhost(j)) continue;
    const r = width * 0.9;
    ctx.globalAlpha = fade * op(j);
    ctx.fillStyle = OUTLINE; ctx.beginPath(); ctx.arc(p[0], p[1], r + 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, Math.PI * 2); ctx.fill();
  }
  // Head: a thin ring at the nose, sized from the body.
  const nose = isGhost('nose') ? null : at('nose');
  if (nose) {
    const r = Math.max(width * 3, scale * 0.045);
    ctx.globalAlpha = fade * op('nose');
    ctx.lineWidth = width + 3; ctx.strokeStyle = OUTLINE; ctx.beginPath(); ctx.arc(nose[0], nose[1], r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = fade * op('nose') * LINE_ALPHA;
    ctx.lineWidth = width; ctx.strokeStyle = main; ctx.beginPath(); ctx.arc(nose[0], nose[1], r, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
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
