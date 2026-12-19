import type { Metadata, Viewport } from 'next';
import { BRAND, DEFAULT_THEME_MODE, THEME_MODES, THEME_STORAGE_KEY, webCamera, webThemes, type WebTheme } from '@pr/core';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import './globals.css';
import { SessionProvider } from '../lib/session';

export const metadata: Metadata = { title: BRAND.name, description: `${BRAND.name}: your training, battles and fuel.` };
// viewport-fit=cover: the bottom tab bar sits above the phone's home indicator (env(safe-area-inset-bottom)).
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: dark)', color: webThemes.dark.bg }, { color: webThemes.purple.bg }],
};

// The ONE web tokens file is packages/core/webTheme.ts. Each theme's values become CSS variables here; globals.css uses
// only these variables for colour, radius, spacing, shadow, blur and touch size. (Older variable names are kept so pages
// that already use var(--accent) etc. pick up the look without logic changes.)
const g = (stops: readonly string[], deg = 135) => `linear-gradient(${deg}deg,${stops.join(',')})`;
const colours = (w: WebTheme) => `color-scheme:${w.scheme};--bg:${w.bg};--bg-grad:${g(w.bgStops, 160)};--text:${w.text};--muted:${w.muted};` +
  `--accent:${w.primary};--primary:${w.primary};--accent-fill:${w.primaryGradient[1]};--on-accent:${w.onPrimary};--grad:${g(w.primaryGradient)};--goal-grad:${g(w.goalGradient)};` +
  `--ring-a:${w.ringGradient[0]};--ring-b:${w.ringGradient[1]};--ring-track:${w.ringTrack};--tint:color-mix(in srgb,${w.primary} 10%,transparent);` +
  `--on-goal:${w.onGoal};--battle:${w.flame};--battle-fill:${w.battleFill};--battle-grad:${g(w.battleGradient)};--on-battle:${w.onBattle};--on-fill:${w.onFill};--danger-fill:${w.dangerFill};` +
  `--card:${w.card};--card-border:${w.cardBorder};--control:${w.control};--control-border:${w.controlBorder};--backdrop:${w.backdrop};` +
  `--cyan:${w.cyan};--cyan-text:${w.cyanText};--flame:${w.flame};--flame-text:${w.flameText};` +
  `--blue:${w.blue};--mint:${w.success};--red:${w.danger};--warn:${w.warn};` +
  `--glass:${w.glass};--glass-strong:${w.glassStrong};--glass-solid:${w.glassSolid};--blur:${w.blur}px;` +
  `--border:${w.border};--hairline:${w.hairline};--surface:${w.surface};--surface-2:${w.glassStrong};` +
  `--shadow-card:${w.shadow.card};--shadow-float:${w.shadow.float};--shadow-glow:${w.shadow.glow};`;
const L = webThemes.purple;
const shared = Object.entries(L.radius).map(([k, v]) => `--r-${k}:${v}px;`).join('') +
  Object.entries(L.space).map(([k, v]) => `--s-${k}:${v}px;`).join('') +
  `--touch:${L.tap}px;--font:${L.font.body};--font-num:${L.font.number};` +
  `--cam-scrim:${webCamera.scrim};--cam-text:${webCamera.text};--cam-good:${webCamera.good};--cam-warn:${webCamera.warn};--cam-bad:${webCamera.bad};`;
// Purple is the default (no data-theme yet, or "purple"); "system" follows the browser.
const vars = `:root{${shared}${colours(L)}}html[data-theme=dark]{${colours(webThemes.dark)}}` +
  `@media (prefers-color-scheme: dark){html[data-theme=system]{${colours(webThemes.dark)}}}`;
// Runs before first paint so the saved choice shows at once (no flash). Device-only: localStorage, never sent anywhere.
const pickTheme = `try{var m=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});document.documentElement.dataset.theme=` +
  `${JSON.stringify(THEME_MODES)}.indexOf(m)>=0?m:${JSON.stringify(DEFAULT_THEME_MODE)}}catch(e){document.documentElement.dataset.theme=${JSON.stringify(DEFAULT_THEME_MODE)}}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme={DEFAULT_THEME_MODE} suppressHydrationWarning>
      <head><style>{vars}</style><script dangerouslySetInnerHTML={{ __html: pickTheme }} /></head>
      <body><SessionProvider>{children}</SessionProvider></body>
    </html>
  );
}
