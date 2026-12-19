import type { Metadata, Viewport } from 'next';
import { BRAND, web } from '@pr/core';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import './globals.css';
import { SessionProvider } from '../lib/session';

export const metadata: Metadata = { title: BRAND.name, description: `${BRAND.name}: your training, battles and fuel.` };
// viewport-fit=cover: the bottom tab bar sits above the phone's home indicator (env(safe-area-inset-bottom)).
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: web.bg };

// The ONE web tokens file is packages/core/webTheme.ts. Every value becomes a CSS variable here; globals.css uses only
// these variables for colour, radius, spacing, shadow, blur and touch size. (Older variable names are kept so pages
// that already use var(--accent) etc. pick up the new look without logic changes.)
const g = (stops: readonly string[], deg = 135) => `linear-gradient(${deg}deg,${stops.join(',')})`;
const vars = `:root{color-scheme:${web.scheme};--bg:${web.bg};--bg-grad:${g(web.bgStops, 160)};--text:${web.text};--muted:${web.muted};` +
  `--accent:${web.primary};--primary:${web.primary};--on-accent:${web.onPrimary};--grad:${g(web.primaryGradient)};--goal-grad:${g(web.goalGradient)};` +
  `--ring-a:${web.ringGradient[0]};--ring-b:${web.ringGradient[1]};--ring-track:${web.ringTrack};--tint:color-mix(in srgb,${web.primary} 10%,transparent);` +
  `--on-goal:${web.onGoal};--battle:${web.flame};--battle-grad:${g(web.battleGradient)};--on-battle:${web.onBattle};--on-fill:${web.onFill};--danger-fill:${web.dangerFill};` +
  `--card:${web.card};--control:${web.control};--backdrop:${web.backdrop};` +
  `--cyan:${web.cyan};--cyan-text:${web.cyanText};--flame:${web.flame};--flame-text:${web.flameText};` +
  `--blue:${web.blue};--mint:${web.success};--red:${web.danger};--warn:${web.warn};` +
  `--glass:${web.glass};--glass-strong:${web.glassStrong};--glass-solid:${web.glassSolid};--blur:${web.blur}px;` +
  `--border:${web.border};--hairline:${web.hairline};--surface:${web.surface};--surface-2:${web.glassStrong};` +
  Object.entries(web.radius).map(([k, v]) => `--r-${k}:${v}px;`).join('') +
  Object.entries(web.space).map(([k, v]) => `--s-${k}:${v}px;`).join('') +
  `--shadow-card:${web.shadow.card};--shadow-float:${web.shadow.float};--shadow-glow:${web.shadow.glow};--touch:${web.tap}px;` +
  `--font:${web.font.body};--font-num:${web.font.number};` +
  `--cam-scrim:${web.camera.scrim};--cam-text:${web.camera.text};--cam-good:${web.camera.good};--cam-warn:${web.camera.warn};--cam-bad:${web.camera.bad}}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head><style>{vars}</style></head>
      <body><SessionProvider>{children}</SessionProvider></body>
    </html>
  );
}
