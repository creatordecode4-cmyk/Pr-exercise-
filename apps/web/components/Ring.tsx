// Progress ring (purple into cyan). The numbers are always written out next to or inside it, so the ring is decoration.
// Over the target (e.g. calories eaten > target) the arc turns red. `value === null` draws only the track (rest days).
import { useId } from 'react';

export function Ring({ value, max, size = 168, stroke = 14 }: { value: number | null; max: number; size?: number; stroke?: number }) {
  const id = useId().replace(/:/g, '');
  const r = size / 2 - stroke / 2 - 2;
  const c = 2 * Math.PI * r;
  const share = value !== null && max > 0 ? Math.min(1, value / max) : 0;
  const over = value !== null && value > max;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <defs>
        <linearGradient id={`rg${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--ring-a)" />
          <stop offset="1" stopColor="var(--ring-b)" />
        </linearGradient>
      </defs>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ring-track)" strokeWidth={stroke} />
      {share > 0 && (
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={over ? 'var(--red)' : `url(#rg${id})`} strokeWidth={stroke}
          strokeLinecap="round" strokeDasharray={`${share * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      )}
    </svg>
  );
}
