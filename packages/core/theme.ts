// Design tokens shared by the phone app (apps/mobile/src/theme.ts) and the web app (apps/web).
// Plain values only: no React Native or CSS types here.

export const color = {
  bg: '#070B16',
  text: '#F2F5FF',
  muted: '#A5B0D0',
  /** The ONE accent. Use `accentGradient` for fills, `accent` for text/icons on dark. */
  accent: '#FFC400',
  accentGradient: ['#FFE45C', '#FFC400', '#FFA800'] as const,
  onAccent: '#070B16',
  blue: '#5B87FF', // opponent, links (lighter than before: AA on raised surfaces too)
  mint: '#2EE6A6', // valid rep
  red: '#FF5470', // mistake
} as const;

export const glass = {
  fill: 'rgba(255,255,255,0.055)',
  border: 'rgba(255,255,255,0.10)',
  borderWidth: 1,
  blur: 20,
} as const;

/** One scale for corners, spacing and depth. The web turns these into CSS variables (apps/web/app/layout.tsx). */
export const radius = { sm: 12, md: 16, lg: 24, xl: 32, pill: 999 } as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const shadow = {
  card: '0 8px 24px rgba(0,0,0,0.35)',
  float: '0 16px 40px rgba(0,0,0,0.55)',
  /** Under the accent "+" button. */
  glow: '0 10px 28px rgba(255,196,0,0.38)',
} as const;

/** Minimum touch target (px) in the phone app. */
export const touch = 44;
/** Comfortable touch target (px) for the web app, used on phone browsers. */
export const tap = 48;

/** Card surface: glass fill over bg, flattened (for contrast maths and the web). */
export const surface = '#151823';
/** Raised surface: bottom bar, sheets. */
export const surfaceRaised = '#1C2131';

/** WCAG 2.x relative luminance of #RRGGBB. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #RRGGBB colors (1..21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
