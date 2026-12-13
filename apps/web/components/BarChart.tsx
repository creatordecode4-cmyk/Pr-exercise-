'use client';
// One-series bar chart: thin bars with rounded tops on a quiet grid, a hover tooltip per bar,
// an optional dashed target line, and the same numbers as a real table (the text alternative).
import { useState } from 'react';

type Props = { title: string; labels: string[]; values: number[]; unit: string; target?: { value: number; label: string } };

// Narrow viewBox so labels stay readable when the chart is scaled down to a phone (about 10px at 390px).
const W = 400, H = 200, PAD = { l: 40, r: 8, t: 12, b: 28 };

export function BarChart({ title, labels, values, unit, target }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(1, ...values, target?.value ?? 0) * 1.1;
  const step = niceStep(top);
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / top);
  const slot = (W - PAD.l - PAD.r) / labels.length;
  const bw = Math.min(28, slot * 0.5);
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);

  return (
    <figure className="chart" style={{ margin: 0 }}>
      <figcaption className="label" style={{ marginBottom: 8 }}>{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="rgba(255,255,255,.07)" />
            <text x={PAD.l - 6} y={y(t) + 4} fill="var(--muted)" fontSize={12} textAnchor="end">{t.toLocaleString()}</text>
          </g>
        ))}
        {values.map((v, i) => {
          const cx = PAD.l + slot * (i + 0.5), h = y(0) - y(v);
          return (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <rect x={cx - slot / 2} y={PAD.t} width={slot} height={H - PAD.t - PAD.b} fill="transparent" />
              {v > 0 && <path d={roundedTop(cx - bw / 2, y(v), bw, h, Math.min(4, h))} fill="var(--accent)" opacity={hover === null || hover === i ? 1 : 0.55} />}
              <text x={cx} y={H - 8} fill="var(--muted)" fontSize={12} textAnchor="middle">{labels[i]}</text>
            </g>
          );
        })}
        {target && (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(target.value)} y2={y(target.value)} stroke="var(--text)" strokeDasharray="5 5" strokeWidth={1.5} />
            <text x={W - PAD.r} y={y(target.value) - 6} fill="var(--text)" fontSize={12} textAnchor="end">{target.label}</text>
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${((PAD.l + slot * (hover + 0.5)) / W) * 100}%`, top: `${(y(values[hover]) / H) * 100}%` }}>
          <strong>{labels[hover]}</strong> · {values[hover].toLocaleString()} {unit}
        </div>
      )}
      <details>
        <summary>Show as table</summary>
        <table>
          <caption className="sr-only">{title}</caption>
          <thead><tr><th scope="col">Day</th><th scope="col" className="num">{unit}</th>{target && <th scope="col" className="num">Target</th>}</tr></thead>
          <tbody>
            {labels.map((l, i) => (
              <tr key={l + i}><th scope="row">{l}</th><td className="num">{values[i].toLocaleString()}</td>{target && <td className="num">{target.value.toLocaleString()}</td>}</tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** 1, 2 or 5 × 10ⁿ, giving 3–6 grid lines. */
function niceStep(top: number) {
  const raw = top / 4, p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw)!;
}

/** Bar with rounded top corners only (the baseline end stays square). */
function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
