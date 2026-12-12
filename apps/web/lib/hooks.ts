'use client';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { friendly } from './db';

const sub = (cb: () => void) => {
  addEventListener('online', cb);
  addEventListener('offline', cb);
  return () => { removeEventListener('online', cb); removeEventListener('offline', cb); };
};

/** navigator.onLine, kept up to date. true during the static build. */
export const useOnline = () => useSyncExternalStore(sub, () => navigator.onLine, () => true);

export type Load<T> = { data: T | null; error: string | null; loading: boolean; reload: () => void };

/**
 * Runs `fn` when `key` changes (null key = wait). Keeps the last good data on a failed reload,
 * so going offline doesn't blank the screen, and retries by itself when the connection comes back.
 */
export function useLoad<T>(key: string | null, fn: () => Promise<T>): Load<T> {
  const online = useOnline();
  const [n, setN] = useState(0);
  const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const reload = useCallback(() => setN((x) => x + 1), []);

  useEffect(() => {
    if (key === null) return;
    let live = true;
    // Shortcut: loading flag set inside the effect (new react-hooks rule). Revisit if moving to a data library.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    set((p) => ({ ...p, loading: true, error: null }));
    fn().then(
      (data) => live && set({ data, error: null, loading: false }),
      (e) => live && set((p) => ({ ...p, error: friendly(e, navigator.onLine), loading: false })),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fn is re-created each render; key and n decide when to load
  }, [key, n]);

  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect -- retry once when back online
  useEffect(() => { if (online && s.error) reload(); }, [online]);
  return { ...s, reload };
}
