// Progress ring for "eaten of target". The numbers are also written out next to it, so the ring is decoration.
export function Ring({ value, max, size = 168 }: { value: number; max: number; size?: number }) {
  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  const share = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.08)" strokeWidth={12} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={value > max ? 'var(--red)' : 'var(--accent)'} strokeWidth={12}
        strokeLinecap="round" strokeDasharray={`${share * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  );
}
