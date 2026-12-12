import type { Metadata } from 'next';
import { BRAND, color, glass, radius, surface, touch } from '@pr/core';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/instrument-serif/400-italic.css';
import './globals.css';
import { SessionProvider } from '../lib/session';

export const metadata: Metadata = { title: BRAND.name, description: `${BRAND.name}: your training, battles and fuel.` };

// Theme tokens come from @pr/core (the same values the phone app uses) and become CSS variables here.
const vars = `:root{--bg:${color.bg};--text:${color.text};--muted:${color.muted};--accent:${color.accent};--on-accent:${color.onAccent};` +
  `--grad:linear-gradient(135deg,${color.accentGradient.join(',')});--blue:${color.blue};--mint:${color.mint};--red:${color.red};` +
  `--glass:${glass.fill};--border:${glass.border};--surface:${surface};--r-md:${radius.md}px;--r-lg:${radius.lg}px;--touch:${touch}px}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head><style>{vars}</style></head>
      <body><SessionProvider>{children}</SessionProvider></body>
    </html>
  );
}
