import { useEffect, useState } from 'react';
import { Gyroscope } from 'expo-sensors';

/**
 * Peak phone rotation over the last second, rad/s, for the "phone steady" setup check.
 * null = no gyroscope (web, some emulators): the check falls back to landmark drift.
 */
export function usePhoneMotion(enabled: boolean): number | null {
  const [peak, setPeak] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let sub: { remove(): void } | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let live = true;
    const samples: { t: number; m: number }[] = [];

    Gyroscope.isAvailableAsync().then((ok) => {
      if (!ok || !live) return;
      Gyroscope.setUpdateInterval(100);
      sub = Gyroscope.addListener(({ x, y, z }) => samples.push({ t: Date.now(), m: Math.hypot(x, y, z) }));
      timer = setInterval(() => {
        const cut = Date.now() - 1000;
        while (samples.length && samples[0].t < cut) samples.shift();
        setPeak(samples.length ? Math.max(...samples.map((s) => s.m)) : null);
      }, 250);
    }).catch(() => setPeak(null));

    return () => {
      live = false;
      sub?.remove();
      if (timer) clearInterval(timer);
    };
  }, [enabled]);

  return enabled ? peak : null;
}
