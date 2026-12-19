// Design tokens shared by the phone app (apps/mobile/src/theme.ts) and the web app (apps/web).
// Plain values only: no React Native or CSS types here.

/** Every colour token a theme must have. The phone and the web read only these keys. */
export type Palette = {
  bg: string;
  text: string;
  muted: string;
  /** Accent as TEXT or icon on the page/cards (AA). Dark: lime. Light: deep green (lime on white is unreadable). */
  accent: string;
  /** Accent as a FILL with `onAccent` text on it (chips, badges, the referee Start button). Lime in both themes. */
  accentFill: string;
  /** Main button fill, `onAccent` label on every stop. */
  accentGradient: readonly [string, string, string];
  onAccent: string;
  /** Soft wash behind a selected item (tab, calendar day). Graphic only, never text. */
  accentSoft: string;
  /** Second accent, ONLY battle and streak: as text/icon. */
  battle: string;
  /** Battle as a fill with `onBattle` text on it. */
  battleFill: string;
  battleGradient: readonly [string, string, string];
  onBattle: string;
  battleSoft: string;
  blue: string; // opponent
  blueLine: string; // opponent card outline
  /** Solid blue badge with white text (the BOT tag). */
  blueFill: string;
  mint: string; // valid rep
  /** Mint as a fill behind `onBattle` dark text (bright in both themes). */
  mintFill: string;
  red: string; // mistake
  redLine: string;
  /** Solid red banner with white text. */
  redFill: string;
  onFill: string;
  /** Tracks and dividers: progress bar background, step lines. */
  track: string;
  /** Outline of an empty step / dot. */
  line: string;
  /** Switch "off" track. */
  off: string;
  /** Disabled tab label / icon (not text people need to read). */
  disabled: string;
  /** Panel over the live camera (opaque enough that its text never depends on the video). */
  scrim: string;
  /** Round button over the live camera, with `camText` icon. */
  camButton: string;
  /** Text and icons drawn straight on the video (always white with a shadow, in both themes). */
  camText: string;
  /** Secondary text drawn straight on the camera picture / black camera area. */
  camMuted: string;
  /** Card surface: solid, no border, no blur. */
  surface: string;
  /** Raised surface: bottom bar, sheets, avatar. */
  surfaceRaised: string;
};

export type Glass = { fill: string; border: string; borderWidth: number; blur: number };
export type Shadow = { card: string; float: string; glow: string; /** Soft shadow under a card ('none' in dark: it would not show). */ cardSoft: string };
export type ThemeTokens = { name: ThemeName; color: Palette; glass: Glass; shadow: Shadow; statusBar: 'light' | 'dark' };

export const THEME_NAMES = ['light', 'dark'] as const;
export type ThemeName = (typeof THEME_NAMES)[number];
/** What the user picks: a theme, or follow the phone / browser setting. */
export type ThemeMode = ThemeName | 'system';
export const THEME_MODES: readonly ThemeMode[] = ['light', 'dark', 'system'];
export const THEME_MODE_LABEL: Record<ThemeMode, string> = { light: 'Light', dark: 'Dark', system: 'Match phone' };
/** Light unless the user picked something else. */
export const DEFAULT_THEME_MODE: ThemeMode = 'light';
/** Saved on the device only (AsyncStorage on the phone, localStorage on the web). Never sent anywhere. */
export const THEME_STORAGE_KEY = 'pr.theme.v1';

export const parseThemeMode = (v: unknown): ThemeMode =>
  typeof v === 'string' && (THEME_MODES as readonly string[]).includes(v) ? (v as ThemeMode) : DEFAULT_THEME_MODE;

/** The theme to draw. `systemDark` null = the device did not say: use the default (Light). */
export const resolveTheme = (mode: ThemeMode, systemDark: boolean | null): ThemeName =>
  mode === 'system' ? (systemDark === null ? 'light' : systemDark ? 'dark' : 'light') : mode;

const DARK: ThemeTokens = {
  name: 'dark',
  statusBar: 'light',
  color: {
    bg: '#0B0C0E',
    text: '#F5F7F2',
    muted: '#A9B0A6',
    accent: '#C8F031',
    accentFill: '#C8F031',
    accentGradient: ['#D7FA5A', '#C8F031', '#B4E01F'],
    onAccent: '#0B0C0E',
    accentSoft: 'rgba(200,240,49,0.14)',
    battle: '#FF8A3D',
    battleFill: '#FF8A3D',
    battleGradient: ['#FFA45E', '#FF8A3D', '#F2701E'],
    onBattle: '#0B0C0E',
    battleSoft: 'rgba(255,138,61,0.14)',
    blue: '#6E95FF',
    blueLine: 'rgba(110,149,255,0.45)',
    blueFill: '#2F56D6',
    mint: '#2EE6A6',
    mintFill: '#2EE6A6',
    red: '#FF5C78',
    redLine: 'rgba(255,92,120,0.45)',
    redFill: '#B3173A',
    onFill: '#FFFFFF',
    track: 'rgba(255,255,255,0.10)',
    line: 'rgba(255,255,255,0.24)',
    off: '#3A3D44',
    disabled: 'rgba(169,176,166,0.4)',
    scrim: 'rgba(11,12,14,0.86)',
    camButton: 'rgba(0,0,0,0.45)',
    camText: '#FFFFFF',
    camMuted: 'rgba(255,255,255,0.78)',
    surface: '#16181B',
    surfaceRaised: '#1F2226',
  },
  glass: { fill: 'rgba(255,255,255,0.06)', border: 'rgba(255,255,255,0.14)', borderWidth: 1, blur: 0 },
  shadow: {
    card: '0 8px 24px rgba(0,0,0,0.45)',
    float: '0 16px 40px rgba(0,0,0,0.6)',
    glow: '0 10px 28px rgba(200,240,49,0.30)',
    cardSoft: 'none',
  },
};

/** The light look from before the dark redesign (lavender page, deep indigo text), with solid white cards and no blur. */
const LIGHT: ThemeTokens = {
  name: 'light',
  statusBar: 'dark',
  color: {
    bg: '#F4F3FB',
    text: '#1E1B4B',
    muted: '#545175',
    accent: '#3D6B00',
    accentFill: '#C8F031',
    accentGradient: ['#D7FA5A', '#C8F031', '#B4E01F'],
    onAccent: '#0B0C0E',
    accentSoft: 'rgba(61,107,0,0.10)',
    battle: '#B54708',
    battleFill: '#FF8A3D',
    battleGradient: ['#FFA45E', '#FF8A3D', '#F2701E'],
    onBattle: '#0B0C0E',
    battleSoft: 'rgba(181,71,8,0.10)',
    blue: '#2457D6',
    blueLine: 'rgba(36,87,214,0.40)',
    blueFill: '#2F56D6',
    mint: '#0B7A55',
    mintFill: '#2EE6A6',
    red: '#C01F3C',
    redLine: 'rgba(192,31,60,0.40)',
    redFill: '#B3173A',
    onFill: '#FFFFFF',
    track: 'rgba(30,27,75,0.10)',
    line: 'rgba(30,27,75,0.25)',
    off: '#C9C8DA',
    disabled: 'rgba(84,81,117,0.4)',
    scrim: 'rgba(255,255,255,0.92)',
    camButton: 'rgba(0,0,0,0.45)',
    camText: '#FFFFFF',
    camMuted: 'rgba(255,255,255,0.78)',
    surface: '#FFFFFF',
    surfaceRaised: '#FFFFFF',
  },
  glass: { fill: 'rgba(30,27,75,0.05)', border: 'rgba(30,27,75,0.16)', borderWidth: 1, blur: 0 },
  shadow: {
    card: '0 6px 20px rgba(30,27,75,0.08)',
    float: '0 14px 36px rgba(30,27,75,0.16)',
    glow: '0 10px 24px rgba(120,160,0,0.30)',
    cardSoft: '0 4px 16px rgba(30,27,75,0.08)',
  },
};

export const themes: Record<ThemeName, ThemeTokens> = { light: LIGHT, dark: DARK };

/** One scale for corners, spacing and depth. The web turns these into CSS variables (apps/web/app/layout.tsx). */
export const radius = { sm: 12, md: 16, lg: 20, xl: 28, pill: 999 } as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Minimum touch target (px) in the phone app. */
export const touch = 48;
/** Comfortable touch target (px) for the web app, used on phone browsers. */
export const tap = 48;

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
