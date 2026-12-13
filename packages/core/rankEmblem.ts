// Rank emblem look per tier, from the approved design (docs/design/rank-emblems.dc.html, data list at the bottom).
// Pure data so the web and (later) the phone app draw the same emblem. Only the tiers that exist in rank.ts today:
// the design's Master, Grandmaster and Apex are left out until rank.ts has them.
import type { Tier } from './rank.ts';

export type EmblemStyle = {
  /** Main metal / flame colour. */
  c1: string;
  /** Light highlight (flame tips, top facet). */
  c2: string;
  /** Dark shade (rim edge, shadow facet). */
  c3: string;
  /** Flame size: grows as you climb (0.78 at Bronze, 1.09 at Legend). */
  flameScale: number;
  /** Chevrons under the gem: 1, 2 or 3. */
  chevrons: 1 | 2 | 3;
  /** Small side flames (Diamond and up). */
  sideFlames: boolean;
  /** Slow dotted ring around the emblem (Legend). */
  halo: boolean;
  /** Tilt animation offset in seconds, so emblems side by side don't move in step. */
  tiltDelay: number;
};

export const RANK_EMBLEMS: Readonly<Record<Tier, EmblemStyle>> = {
  Bronze: { c1: '#E8863F', c2: '#FFD2A1', c3: '#8A3D12', flameScale: 0.78, chevrons: 1, sideFlames: false, halo: false, tiltDelay: 0 },
  Silver: { c1: '#9DB8D1', c2: '#F1F7FC', c3: '#5E7A94', flameScale: 0.84, chevrons: 1, sideFlames: false, halo: false, tiltDelay: -1.2 },
  Gold: { c1: '#FFC83D', c2: '#FFF1B8', c3: '#B87700', flameScale: 0.9, chevrons: 2, sideFlames: false, halo: false, tiltDelay: -2.4 },
  Platinum: { c1: '#3DD6C4', c2: '#D2FFF9', c3: '#138C7F', flameScale: 0.95, chevrons: 2, sideFlames: false, halo: false, tiltDelay: -3.6 },
  Diamond: { c1: '#4FB5FF', c2: '#DDF1FF', c3: '#1C6FD1', flameScale: 1.0, chevrons: 2, sideFlames: true, halo: false, tiltDelay: -4.8 },
  Legend: { c1: '#FF4D4D', c2: '#FFE3D1', c3: '#A81616', flameScale: 1.09, chevrons: 3, sideFlames: true, halo: true, tiltDelay: -3 },
};

/** Style for a tier. An unknown value (old data, a typo) falls back to Bronze rather than drawing nothing. */
export function emblemStyle(tier: string): EmblemStyle {
  return Object.hasOwn(RANK_EMBLEMS, tier) ? RANK_EMBLEMS[tier as Tier] : RANK_EMBLEMS.Bronze;
}
