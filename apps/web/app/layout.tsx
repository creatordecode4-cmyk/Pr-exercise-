import type { Metadata, Viewport } from 'next';
import { BRAND, color, glass, radius, shadow, space, surface, surfaceRaised, tap } from '@pr/core';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/instrument-serif/400-italic.css';
import './globals.css';
import { SessionProvider } from '../lib/session';

export const metadata: Metadata = { title: BRAND.name, description: `${BRAND.name}: your training, battles and fuel.` };
// viewport-fit=cover: the bottom tab bar sits above the phone's home indicator (env(safe-area-inset-bottom)).
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: color.bg };

// The ONE tokens file is packages/core/theme.ts (shared with the phone app). Every value becomes a CSS variable here;
// globals.css uses only these variables for colour, radius, spacing, shadow and touch size.
const vars = `:root{--bg:${color.bg};--text:${color.text};--muted:${color.muted};--accent:${color.accent};--on-accent:${color.onAccent};` +
  `--grad:linear-gradient(135deg,${color.accentGradient.join(',')});--blue:${color.blue};--mint:${color.mint};--red:${color.red};` +
  `--glass:${glass.fill};--border:${glass.border};--surface:${surface};--surface-2:${surfaceRaised};` +
  Object.entries(radius).map(([k, v]) => `--r-${k}:${v}px;`).join('') +
  Object.entries(space).map(([k, v]) => `--s-${k}:${v}px;`).join('') +
  `--shadow-card:${shadow.card};--shadow-float:${shadow.float};--shadow-glow:${shadow.glow};--touch:${tap}px}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head><style>{vars}</style></head>
      <body><SessionProvider>{children}</SessionProvider></body>
    </html>
  );
}
