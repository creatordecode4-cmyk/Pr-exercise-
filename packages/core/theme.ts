// Design tokens shared by the phone app (apps/mobile/src/theme.ts) and the web app (apps/web).
// Plain values only: no React Native or CSS types here.

export const color = {
  /** Near-black page. */
  bg: '#0B0C0E',
  text: '#F5F7F2',
  muted: '#A9B0A6',
  /** The ONE main accent (lime): main buttons, progress, selected tab. `accent` also works as text/icons on dark. */
  accent: '#C8F031',
  accentGradient: ['#D7FA5A', '#C8F031', '#B4E01F'] as const,
  onAccent: '#0B0C0E',
  /** Soft lime wash behind a selected item (tab, calendar day). Graphic only, never text. */
  accentSoft: 'rgba(200,240,49,0.14)',
  /** The second accent (orange): ONLY battle and streak. */
  battle: '#FF8A3D',
  battleGradient: ['#FFA45E', '#FF8A3D', '#F2701E'] as const,
  onBattle: '#0B0C0E',
  battleSoft: 'rgba(255,138,61,0.14)',
  blue: '#6E95FF', // opponent
  blueLine: 'rgba(110,149,255,0.45)', // opponent card outline
  /** Solid blue badge with white text (the BOT tag). */
  blueFill: '#2F56D6',
  mint: '#2EE6A6', // valid rep
  red: '#FF5C78', // mistake
  redLine: 'rgba(255,92,120,0.45)',
  /** Solid red banner with white text (6.8:1). */
  redFill: '#B3173A',
  onFill: '#FFFFFF',
  /** Tracks and dividers: progress bar background, step lines. */
  track: 'rgba(255,255,255,0.10)',
  /** Outline of an empty step / dot. */
  line: 'rgba(255,255,255,0.24)',
  /** Switch "off" track. */
  off: '#3A3D44',
  /** Disabled tab label / icon (not text people need to read). */
  disabled: 'rgba(169,176,166,0.4)',
  /** Dark panel over the live camera. */
  scrim: 'rgba(11,12,14,0.86)',
  /** Button over the live camera. */
  camButton: 'rgba(0,0,0,0.45)',
} as const;

/** Controls only (inputs, secondary buttons, chips): one thin outline so they read as tappable. Cards have no border. */
export const glass = {
  fill: 'rgba(255,255,255,0.06)',
  border: 'rgba(255,255,255,0.14)',
  borderWidth: 1,
  /** No backdrop blur any more: cards are solid, so there is nothing to blur. */
  blur: 0,
} as const;

/** One scale for corners, spacing and depth. The web turns these into CSS variables (apps/web/app/layout.tsx). */
export const radius = { sm: 12, md: 16, lg: 20, xl: 28, pill: 999 } as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const shadow = {
  card: '0 8px 24px rgba(0,0,0,0.45)',
  float: '0 16px 40px rgba(0,0,0,0.6)',
  /** Under the accent "+" button. */
  glow: '0 10px 28px rgba(200,240,49,0.30)',
} as const;

/** Minimum touch target (px) in the phone app. */
export const touch = 48;
/** Comfortable touch target (px) for the web app, used on phone browsers. */
export const tap = 48;

/** Card surface: solid, no border, no blur. */
export const surface = '#16181B';
/** Raised surface: bottom bar, sheets, avatar. */
export const surfaceRaised = '#1F2226';

/** Header icon per main tab, so the screens do not all look the same. Battle wears the battle accent. */
export const TAB_HEADER = {
  home: { icon: 'home', tone: 'accent' },
  train: { icon: 'barbell', tone: 'accent' },
  battle: { icon: 'flash', tone: 'battle' },
  food: { icon: 'restaurant', tone: 'accent' },
  progress: { icon: 'stats-chart', tone: 'accent' },
} as const satisfies Record<string, { icon: string; tone: 'accent' | 'battle' }>;
export type TabKey = keyof typeof TAB_HEADER;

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
