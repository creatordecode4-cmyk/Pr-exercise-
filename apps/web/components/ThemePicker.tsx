'use client';
// Purple / Dark / Match phone. Saved in this browser only (localStorage); nothing is sent anywhere.
// layout.tsx applies the saved choice before the first paint (html[data-theme]); this reads and changes it.
import { useId, useSyncExternalStore } from 'react';
import { parseThemeMode, THEME_MODE_LABEL, THEME_MODES, THEME_STORAGE_KEY, type ThemeMode } from '@pr/core';

const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const current = (): ThemeMode => parseThemeMode(document.documentElement.dataset.theme);

function pick(m: ThemeMode) {
  document.documentElement.dataset.theme = m;
  try { localStorage.setItem(THEME_STORAGE_KEY, m); } catch { /* private mode: applies for this visit only */ }
  listeners.forEach((f) => f()); // every picker on the page (sidebar + top bar) shows the same choice
}

export function ThemePicker() {
  const id = useId();
  const mode = useSyncExternalStore(subscribe, current, () => null); // null on the server: no guess before the page reads it
  return (
    <span className="theme-pick">
      <label htmlFor={id} className="sr-only">Theme</label>
      <select id={id} value={mode ?? ''} onChange={(e) => pick(parseThemeMode(e.target.value))} disabled={mode === null}>
        {mode === null && <option value="">Theme</option>}
        {THEME_MODES.map((m) => <option key={m} value={m}>{THEME_MODE_LABEL[m]}</option>)}
      </select>
    </span>
  );
}
