// Design tokens for the WEB app's light "glass" look. The one place the web app takes colour, radius, shadow, blur,
// spacing and type from (apps/web/app/layout.tsx turns them into CSS variables). The phone app keeps its own dark
// tokens in theme.ts; radius/space/tap sizes are shared from there so both apps keep the same rhythm.
// Every text colour here is checked for WCAG AA (4.5:1) in webTheme.test.ts against all page and card surfaces.
import { radius, space, tap } from './theme.ts';

export const web = {
  /** Page background: soft lavender to blue. `bgStops` are also the contrast test's worst cases. */
  bgStops: ['#EFEBFF', '#E8ECFF', '#E0F0FF'] as const,
  /** Solid colour under the gradient (browser chrome, overscroll). */
  bg: '#E8ECFF',
  text: '#1E1B4B', // deep indigo
  muted: '#545175',
  /** Purple primary: links, icons, selected states, text on glass. */
  primary: '#6342E0',
  /** Button / goal-card gradient. White text sits on every stop. */
  primaryGradient: ['#6A4BEE', '#4A35C9'] as const,
  onPrimary: '#FFFFFF',
  /** "Today's goal" card: purple into blue. White text on both ends. */
  goalGradient: ['#5B3FE0', '#2F5BD0'] as const,
  /** Progress ring: purple into cyan (graphic only, never behind text). */
  ringGradient: ['#8B5CF6', '#22C3E6'] as const,
  ringTrack: 'rgba(99,66,224,0.12)',
  cyan: '#22C3E6', // graphic accent
  cyanText: '#0B6E87',
  flame: '#F97316', // streak flame icon
  flameText: '#B93E0A',
  success: '#0B7A55',
  danger: '#C01F3C',
  warn: '#8F5200',
  blue: '#2457D6',
  /** Frosted glass surfaces. `surface` is the glass flattened over the page, for contrast maths. */
  glass: 'rgba(255,255,255,0.62)',
  glassStrong: 'rgba(255,255,255,0.82)',
  /** Used instead of glass where backdrop-filter is missing or the user asked for less transparency. */
  glassSolid: '#F8F7FF',
  surface: '#F7F6FF',
  border: 'rgba(255,255,255,0.75)',
  hairline: 'rgba(30,27,75,0.10)',
  blur: 18,
  shadow: {
    card: '0 10px 30px rgba(76,60,170,0.12), 0 1px 2px rgba(30,27,75,0.06)',
    float: '0 18px 44px rgba(76,60,170,0.22)',
    glow: '0 12px 28px rgba(99,66,224,0.42)',
  },
  radius: { ...radius, lg: 24, xl: 32 },
  space,
  tap,
  font: {
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    /** Big numbers (counts, rings). Condensed with tabular figures. */
    number: "'Barlow Condensed', 'Plus Jakarta Sans', sans-serif",
  },
  /** Full-screen camera: dark translucent controls over live video; bright status colours that read on video. */
  camera: {
    scrim: 'rgba(12,10,30,0.62)',
    text: '#FFFFFF',
    good: '#2EE6A6',
    warn: '#FFC400',
    bad: '#FF5470',
  },
} as const;
