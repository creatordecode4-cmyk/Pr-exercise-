// Design tokens for the WEB app. Same look as the phone: near-black page, ONE lime accent for main buttons and
// progress, orange only for battle/streak, solid cards with no border or blur. Values come from theme.ts so the two
// apps cannot drift; apps/web/app/layout.tsx turns them into CSS variables and globals.css uses only those.
// Every text colour here is checked for WCAG AA (4.5:1) in webTheme.test.ts against all page and card surfaces.
import { color, glass, radius, shadow, space, surface, surfaceRaised, tap } from './theme.ts';

export const web = {
  scheme: 'dark',
  /** Page background: near-black with a barely-there lift in the middle. Also the contrast test's worst cases. */
  bgStops: [color.bg, '#0F1113', color.bg] as const,
  /** Solid colour under the gradient (browser chrome, overscroll). */
  bg: color.bg,
  text: color.text,
  muted: color.muted,
  /** Lime: main buttons, progress, links, selected states. */
  primary: color.accent,
  primaryGradient: color.accentGradient,
  onPrimary: color.onAccent,
  /** "Today's goal" card: lime, dark text on both ends. */
  goalGradient: ['#C8F031', '#A6DB1C'] as const,
  onGoal: color.onAccent,
  /** Progress ring: lime into mint (graphic only, never behind text). */
  ringGradient: [color.accent, color.mint] as const,
  ringTrack: color.track,
  cyan: '#5FD4F0', // graphic accent
  cyanText: '#5FD4F0',
  /** Battle and streak only. */
  flame: color.battle,
  flameText: color.battle,
  battleGradient: color.battleGradient,
  onBattle: color.onBattle,
  success: color.mint,
  danger: color.red,
  /** Solid red button with white text. */
  dangerFill: color.redFill,
  onFill: color.onFill,
  warn: '#FFC24D',
  blue: color.blue,
  /** Controls (buttons, inputs, chips): a light fill and one thin outline. */
  glass: glass.fill,
  /** Cards: solid surfaces, no blur. */
  glassStrong: surfaceRaised,
  glassSolid: surface,
  surface,
  card: surface,
  control: glass.fill,
  border: glass.border,
  hairline: 'rgba(255,255,255,0.10)',
  /** Behind an open sheet / dialog. */
  backdrop: 'rgba(0,0,0,0.6)',
  blur: glass.blur,
  shadow,
  radius,
  space,
  tap,
  font: {
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    /** Big numbers (counts, rings). Condensed with tabular figures. */
    number: "'Barlow Condensed', 'Plus Jakarta Sans', sans-serif",
  },
  /** Full-screen camera: dark translucent controls over live video; bright status colours that read on video. */
  camera: {
    scrim: 'rgba(11,12,14,0.62)',
    text: '#FFFFFF',
    good: color.mint,
    warn: '#FFC400',
    bad: color.red,
  },
} as const;
