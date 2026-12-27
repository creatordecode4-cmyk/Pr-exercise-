// Which theme the phone shows: Dark (black and lime, the default) / Purple / Match phone. Saved on this phone only (AsyncStorage), never sent anywhere.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseThemeMode, PHONE_DEFAULT_THEME_MODE, resolveTheme, THEME_STORAGE_KEY, type ThemeMode, type ThemeName } from '@pr/core';
import { activeTheme, applyTheme } from '../theme';

type Ctx = {
  mode: ThemeMode;
  name: ThemeName;
  /** Resolves to null when saved, or a short sentence when the phone refused to save it. */
  setMode: (m: ThemeMode) => Promise<string | null>;
};
const ThemeCtx = createContext<Ctx | null>(null);

export function useThemeMode() {
  const c = useContext(ThemeCtx);
  if (!c) throw new Error('useThemeMode outside ThemeProvider');
  return c;
}

/**
 * Loads the saved choice before the first paint (children wait, like fonts), applies it to the live tokens,
 * and re-mounts `children` (keyed by theme) whenever the shown theme changes, so every screen re-reads them.
 */
export function ThemeProvider({ children }: { children: (name: ThemeName) => ReactNode }) {
  const scheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((v) => setModeState(parseThemeMode(v, PHONE_DEFAULT_THEME_MODE)))
      .catch(() => setModeState(PHONE_DEFAULT_THEME_MODE)); // unreadable -> the default (Dark)
  }, []);

  const setMode = useCallback(async (m: ThemeMode) => {
    setModeState(m);
    try {
      await AsyncStorage.setItem(THEME_STORAGE_KEY, m);
      return null;
    } catch {
      return 'Shown now, but this phone did not save it. It resets when the app restarts.';
    }
  }, []);

  if (!mode) return null;
  const name = resolveTheme(mode, scheme == null ? null : scheme === 'dark');
  if (activeTheme() !== name) applyTheme(name); // before children render, so they read the new values
  return <ThemeCtx.Provider value={{ mode, name, setMode }}>{children(name)}</ThemeCtx.Provider>;
}
