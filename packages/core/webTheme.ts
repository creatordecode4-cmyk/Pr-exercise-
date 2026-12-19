// Design tokens for the WEB app, one set per theme, built from the shared phone tokens in theme.ts so the two apps
// cannot drift. apps/web/app/layout.tsx turns each set into CSS variables under html[data-theme=...]; globals.css uses
// only those variables. Every text colour here is checked for WCAG AA (4.5:1) in webTheme.test.ts on all its surfaces.
import { radius, space, tap, themes, type ThemeName, type ThemeTokens } from './theme.ts';

/** Full-screen camera: dark translucent controls over live video; bright status colours that read on video. Same in both themes. */
export const webCamera = {
  scrim: 'rgba(11,12,14,0.62)',
  text: '#FFFFFF',
  good: '#2EE6A6',
  warn: '#FFC400',
  bad: '#FF5C78',
} as const;

type Extra = {
  bgStops: readonly [string, string, string];
  goalGradient: readonly [string, string];
  ringB: string;
  cyan: string;
  cyanText: string;
  warn: string;
  hairline: string;
  backdrop: string;
};

const EXTRA: Record<ThemeName, Extra> = {
  dark: {
    bgStops: ['#0B0C0E', '#0F1113', '#0B0C0E'],
    goalGradient: ['#C8F031', '#A6DB1C'],
    ringB: '#2EE6A6',
    cyan: '#5FD4F0',
    cyanText: '#5FD4F0',
    warn: '#FFC24D',
    hairline: 'rgba(255,255,255,0.10)',
    backdrop: 'rgba(0,0,0,0.6)',
  },
  // The lavender page of the old light look (before the dark redesign).
  light: {
    bgStops: ['#EFEBFF', '#E8ECFF', '#E0F0FF'],
    goalGradient: ['#C8F031', '#A6DB1C'],
    ringB: '#22C3E6',
    cyan: '#22C3E6',
    cyanText: '#0B6E87',
    warn: '#8F5200',
    hairline: 'rgba(30,27,75,0.10)',
    backdrop: 'rgba(30,27,75,0.38)',
  },
};

function build(t: ThemeTokens, x: Extra) {
  const c = t.color;
  return {
    scheme: t.name,
    /** Page background (gradient stops). Also the contrast test's worst cases. */
    bgStops: x.bgStops,
    /** Solid colour under the gradient (browser chrome, overscroll). */
    bg: x.bgStops[1],
    text: c.text,
    muted: c.muted,
    /** Accent as text, links, icons, selected states. */
    primary: c.accent,
    /** Main button fill: lime with dark text, in both themes. */
    primaryGradient: c.accentGradient,
    onPrimary: c.onAccent,
    /** "Today's goal" card: lime, dark text on both ends. */
    goalGradient: x.goalGradient,
    onGoal: c.onAccent,
    /** Progress ring (graphic only, never behind text). */
    ringGradient: [c.accentFill, x.ringB] as const,
    ringTrack: c.track,
    cyan: x.cyan,
    cyanText: x.cyanText,
    /** Battle and streak only: as text/icon, and as a fill with dark text. */
    flame: c.battle,
    flameText: c.battle,
    battleFill: c.battleFill,
    battleGradient: c.battleGradient,
    onBattle: c.onBattle,
    success: c.mint,
    danger: c.red,
    dangerFill: c.redFill,
    onFill: c.onFill,
    warn: x.warn,
    blue: c.blue,
    /** Controls (buttons, inputs, chips): a light fill and one thin outline. */
    glass: t.glass.fill,
    glassStrong: c.surfaceRaised,
    glassSolid: c.surface,
    surface: c.surface,
    /** Cards: solid surfaces, no blur, a soft shadow in Light. */
    card: c.surface,
    control: t.glass.fill,
    border: t.glass.border,
    hairline: x.hairline,
    backdrop: x.backdrop,
    blur: t.glass.blur,
    shadow: t.shadow,
    radius,
    space,
    tap,
    font: {
      body: "'Plus Jakarta Sans', system-ui, sans-serif",
      /** Big numbers (counts, rings). Condensed with tabular figures. */
      number: "'Barlow Condensed', 'Plus Jakarta Sans', sans-serif",
    },
    camera: webCamera,
  };
}

export type WebTheme = ReturnType<typeof build>;
export const webThemes: Record<ThemeName, WebTheme> = { light: build(themes.light, EXTRA.light), dark: build(themes.dark, EXTRA.dark) };
