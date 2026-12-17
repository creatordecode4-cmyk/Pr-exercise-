// The drawn skeleton (close-camera feedback: "not glued to the body, shakes, sometimes disappears"). The counter's
// steadied frame (steady.ts, slow: it must never invent movement) was drawn as it was, and a frame with no pose cleared
// the figure. The overlay now has ITS OWN filter on the lock-checked landmarks (never the counting filter's output, and
// the counting filter never sees this one):
//
//   live      a 1 Euro per coordinate, faster than the counting one (MIN_CUT Hz) so it stays on the body
//   no pose   hold the last figure HOLD_MS, moving on at its last speed, damped and for at most EXTRAP_MS; then fade
//             out over FADE_MS. Never cleared at once.
//   back      after a gap longer than RESET_GAP_MS the filter starts over at the new place (no slide across)
//   ghosts    joints under GHOST_VIS visibility are drawn as dashed "ghost" lines
//
// Timestamps are the frame's capture time; a repeated or older one is ignored. Pure, unit-tested. Config: SUPPORT.OVERLAY.
import type { Frame, Joint, Landmark } from '../types.ts';
import { SUPPORT } from './config.ts';

const C = () => SUPPORT.OVERLAY;

function euro() {
  let x: number | null = null, dx = 0, t = -Infinity;
  const a = (cut: number, dt: number) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
  return {
    push(v: number, now: number): number {
      if (x === null) { x = v; t = now; dx = 0; return v; }
      if (now <= t) return x;
      const dt = (now - t) / 1000;
      t = now;
      dx += a(1, dt) * ((v - x) / dt - dx);
      x += a(C().MIN_CUT + C().BETA * Math.abs(dx), dt) * (v - x);
      return x;
    },
    reset() { x = null; dx = 0; t = -Infinity; },
  };
}

export type OverlayOut = {
  /** Joints to draw (picture coordinates; visibility kept), or null = draw nothing. */
  frame: Frame | null;
  /** 0..1 opacity of the whole figure. */
  alpha: number;
  /** Joints to draw as dashed ghost lines (low visibility). */
  ghost: ReadonlySet<Joint>;
  state: 'live' | 'held' | 'fading' | 'gone';
};

export function createOverlay() {
  const filters = new Map<Joint, [ReturnType<typeof euro>, ReturnType<typeof euro>]>();
  // Speed for the hold's short extrapolation, from the raw points (the 1 Euro's own speed reads high on a steady move).
  const vel = new Map<Joint, { x: number; y: number; t: number; vx: number; vy: number }>();
  let last: { t: number; j: Frame['j'] } | null = null;
  let lastT = -Infinity;

  const empty: OverlayOut = { frame: null, alpha: 0, ghost: new Set(), state: 'gone' };

  return {
    /** Feed every frame (null or an empty frame = no pose this frame). */
    push(f: Frame | null, t: number): OverlayOut {
      const c = C();
      if (t <= lastT && last) return { frame: { t: last.t, j: last.j }, alpha: 1, ghost: ghosts(last.j), state: 'live' };
      lastT = Math.max(lastT, t);
      const live = f !== null && Object.keys(f.j).length > 0;
      if (live) {
        if (!last || t - last.t > c.RESET_GAP_MS) { filters.clear(); vel.clear(); }
        const j: Frame['j'] = {};
        for (const [k, l] of Object.entries(f!.j) as [Joint, Landmark][]) {
          let fl = filters.get(k);
          if (!fl) { fl = [euro(), euro()]; filters.set(k, fl); }
          j[k] = [fl[0].push(l[0], t), fl[1].push(l[1], t), l[2], l[3]];
          const v = vel.get(k);
          if (v && t > v.t) {
            const dt = (t - v.t) / 1000;
            v.vx += 0.3 * ((l[0] - v.x) / dt - v.vx); v.vy += 0.3 * ((l[1] - v.y) / dt - v.vy);
            v.x = l[0]; v.y = l[1]; v.t = t;
          } else if (!v) vel.set(k, { x: l[0], y: l[1], t, vx: 0, vy: 0 });
        }
        last = { t, j };
        return { frame: { t, j }, alpha: 1, ghost: ghosts(j), state: 'live' };
      }
      if (!last) return empty;
      const gap = t - last.t;
      if (gap > c.HOLD_MS + c.FADE_MS) return empty;
      // Held: moved on at the last speed, damped, at most EXTRAP_MS worth.
      const ahead = Math.min(gap, c.EXTRAP_MS) / 1000 * c.EXTRAP_DAMP;
      const j: Frame['j'] = {};
      for (const [k, l] of Object.entries(last.j) as [Joint, Landmark][]) {
        const v = vel.get(k);
        j[k] = v ? [l[0] + v.vx * ahead, l[1] + v.vy * ahead, l[2], l[3]] : l;
      }
      const fading = gap > c.HOLD_MS;
      const alpha = fading ? Math.max(0, 1 - (gap - c.HOLD_MS) / c.FADE_MS) : 1;
      return { frame: { t, j }, alpha, ghost: ghosts(j), state: fading ? 'fading' : 'held' };
    },
    reset() { filters.clear(); vel.clear(); last = null; lastT = -Infinity; },
  };
}

function ghosts(j: Frame['j']): Set<Joint> {
  const g = new Set<Joint>();
  for (const [k, l] of Object.entries(j) as [Joint, Landmark][]) if (l[3] < C().GHOST_VIS) g.add(k);
  return g;
}
