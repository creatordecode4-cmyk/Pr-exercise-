'use client';
// Rank emblem: metal shield, faceted gem, a flame that never goes out, chevrons, embers, a sheen sweep and a slow 3D tilt.
// Drawn from the approved design (docs/design/rank-emblems.dc.html); colours, flame size and chevrons come from
// packages/core/rankEmblem.ts. Animations are CSS only (transform/opacity, no SVG filters) and live in globals.css under
// .rank-emblem. They pause while the emblem is off screen, stop under prefers-reduced-motion, and on low-end phones
// (html.lite) only the flame, gem and sheen move.
import { emblemStyle } from '@pr/core';
import { useEffect, useId, useRef } from 'react';

const SHIELD = 'M100 106 L152 120 V170 C152 200 128 218 100 230 C72 218 48 200 48 170 V120 Z';
const BODY = 'M100 116 L142 128 V169 C142 193 122 208 100 218 C78 208 58 193 58 169 V128 Z';
const GEM = 'M100 130 L120 150 L100 172 L80 150 Z';
const SIDE = 'M52 72 C60 88 70 94 66 112 C64 122 58 128 52 128 C44 128 40 122 40 114 C38 98 48 90 52 72 Z';
const EMBERS: { cx: number; cy: number; r: number; c: 'c1' | 'c2' | 'w' }[] = [
  { cx: 76, cy: 84, r: 2.2, c: 'c2' }, { cx: 124, cy: 78, r: 1.8, c: 'c1' }, { cx: 98, cy: 62, r: 2, c: 'w' },
  { cx: 64, cy: 100, r: 1.6, c: 'c1' }, { cx: 136, cy: 96, r: 2.2, c: 'c2' }, { cx: 108, cy: 50, r: 1.5, c: 'w' },
];
const CHEVRONS = [
  { d: 'M84 184 L100 192 L116 184', w: 3.2, c: 'c2' as const },
  { d: 'M88 192 L100 198 L112 192', w: 3, c: 'c1' as const },
  { d: 'M92 199 L100 203 L108 199', w: 2.6, c: 'c1' as const },
];

/**
 * `size` is the width in px (height is 1.2 x). Decorative by default, because the rank name is always written next to it;
 * pass `label` only where the emblem stands alone.
 */
export function RankEmblem({ tier, size = 120, label }: { tier: string; size?: number; label?: string }) {
  const e = emblemStyle(tier);
  const id = 're' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const u = (n: string) => `url(#${n}-${id})`;
  const col = { c1: e.c1, c2: e.c2, w: '#FFFFFF' };
  const ref = useRef<SVGSVGElement>(null);

  // Pause every animation inside while the emblem is off screen. Set on the element directly: no React re-render.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([en]) => { el.toggleAttribute('data-off', !en?.isIntersecting); });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <span className="rank-emblem" style={{ width: size, height: size * 1.2, perspective: size * 3.2 }}>
      <svg ref={ref} className="re-emb" style={{ animationDelay: `${e.tiltDelay}s` }} width={size} height={size * 1.2} viewBox="0 0 200 240"
        {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: false })}>
        <defs>
          <radialGradient id={`au-${id}`} cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor={e.c1} stopOpacity={0.55} /><stop offset="100%" stopColor={e.c1} stopOpacity={0} /></radialGradient>
          <radialGradient id={`fo-${id}`} cx="50%" cy="90%" r="85%"><stop offset="0%" stopColor={e.c2} /><stop offset="45%" stopColor={e.c1} /><stop offset="100%" stopColor={e.c3} /></radialGradient>
          <linearGradient id={`fm-${id}`} x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stopColor={e.c1} /><stop offset="60%" stopColor={e.c2} /><stop offset="100%" stopColor="#FFFFFF" /></linearGradient>
          <linearGradient id={`rim-${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor={e.c2} /><stop offset="35%" stopColor={e.c1} /><stop offset="70%" stopColor={e.c3} /><stop offset="100%" stopColor={e.c1} /></linearGradient>
          <linearGradient id={`bd-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3A3478" /><stop offset="100%" stopColor="#0E0C22" /></linearGradient>
          <radialGradient id={`ti-${id}`} cx="50%" cy="100%" r="80%"><stop offset="0%" stopColor={e.c1} stopOpacity={0.38} /><stop offset="100%" stopColor={e.c1} stopOpacity={0} /></radialGradient>
          <radialGradient id={`gs-${id}`} cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor="#000000" stopOpacity={0.55} /><stop offset="100%" stopColor="#000000" stopOpacity={0} /></radialGradient>
          <linearGradient id={`sh-${id}`} x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#FFFFFF" stopOpacity={0} /><stop offset="50%" stopColor="#FFFFFF" stopOpacity={0.55} /><stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} /></linearGradient>
          <clipPath id={`cs-${id}`}><path d={SHIELD} /></clipPath>
          <clipPath id={`cg-${id}`}><path d={GEM} /></clipPath>
        </defs>

        <ellipse cx="100" cy="233" rx="62" ry="9" fill={u('gs')} />
        {e.halo && <circle className="re-halo" cx="100" cy="124" r="97" fill="none" stroke={e.c2} strokeWidth={1.6} strokeDasharray="2 9" strokeLinecap="round" opacity={0.8} />}

        <g transform={`translate(100 130) scale(${e.flameScale}) translate(-100 -130)`}>
          <circle className="re-aura" cx="100" cy="84" r="86" fill={u('au')} />
          {e.sideFlames && (
            <>
              <g><path className="re-fl re-fl3" d={SIDE} fill={u('fo')} opacity={0.92} /></g>
              <g transform="translate(200 0) scale(-1 1)"><path className="re-fl re-fl3" style={{ animationDelay: '-.3s' }} d={SIDE} fill={u('fo')} opacity={0.92} /></g>
            </>
          )}
          <path className="re-fl" d="M100 10 C120 44 154 58 146 104 C142 124 122 134 100 134 C78 134 58 124 54 104 C46 58 80 44 100 10 Z" fill={u('fo')} />
          <path className="re-fl re-fl2" d="M100 46 C113 67 130 76 126 102 C124 117 113 124 100 124 C87 124 76 117 74 102 C70 76 87 67 100 46 Z" fill={u('fm')} />
          <path className="re-fl re-fl3" d="M100 76 C107 89 116 94 114 108 C113 115 107 120 100 120 C93 120 87 115 86 108 C84 94 93 89 100 76 Z" fill="#FFFFFF" opacity={0.92} />
          {EMBERS.map((m, i) => <circle key={i} className={`re-em re-e${i + 1}`} cx={m.cx} cy={m.cy} r={m.r} fill={col[m.c]} />)}
        </g>

        <path d="M100 110 L156 125 V172 C156 204 131 222 100 235 C69 222 44 204 44 172 V125 Z" fill="#000000" opacity={0.45} transform="translate(0 3)" />
        <path d={SHIELD} fill={u('rim')} stroke={e.c3} strokeWidth={1.2} strokeLinejoin="round" />
        <path d={BODY} fill={u('bd')} />
        <path d={BODY} fill={u('ti')} />
        <path d="M100 116 L58 128 V169 C58 193 78 208 100 218 Z" fill="#000000" opacity={0.28} />
        <path d="M100 116 L142 128 V169 C142 193 122 208 100 218 Z" fill="#FFFFFF" opacity={0.07} />
        <path d={BODY} fill="none" stroke="#000000" strokeOpacity={0.5} strokeWidth={2.2} />
        <path d="M100 109 L148 122" fill="none" stroke="#FFFFFF" strokeOpacity={0.75} strokeWidth={1.6} strokeLinecap="round" />
        <path d="M100 109 L52 122 V169" fill="none" stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
        <g clipPath={u('cs')}><g transform="skewX(-20)"><rect className="re-sw" x="20" y="100" width="26" height="140" fill={u('sh')} /></g></g>

        {CHEVRONS.slice(0, e.chevrons).map((c) => (
          <path key={c.d} className="re-ch" d={c.d} fill="none" stroke={col[c.c]} strokeWidth={c.w} strokeLinecap="round" strokeLinejoin="round" />
        ))}

        <g className="re-gem">
          <path d={GEM} fill={e.c3} />
          <path d="M100 130 L80 150 L100 150 Z" fill={e.c2} />
          <path d="M100 130 L120 150 L100 150 Z" fill={e.c1} />
          <path d="M80 150 L100 172 L100 150 Z" fill={e.c1} opacity={0.85} />
          <path d="M120 150 L100 172 L100 150 Z" fill={e.c3} />
          <path d="M120 150 L100 172 L100 150 Z" fill="#000000" opacity={0.2} />
          <g clipPath={u('cg')}><g transform="skewX(-20)"><rect className="re-sw re-sw2" x="70" y="126" width="12" height="50" fill={u('sh')} /></g></g>
          <path d={GEM} fill="none" stroke="#FFFFFF" strokeOpacity={0.75} strokeWidth={1} strokeLinejoin="round" />
        </g>
        <path className="re-tw" d="M88 138 L89.6 142.4 L94 144 L89.6 145.6 L88 150 L86.4 145.6 L82 144 L86.4 142.4 Z" fill="#FFFFFF" />
      </svg>
    </span>
  );
}

/** The emblem on a small dark stage (like the design's card), so pale flames still read on the light theme. Square, `size` px. */
export function EmblemTile({ tier, size = 64, label }: { tier: string; size?: number; label?: string }) {
  const glow = `${emblemStyle(tier).c1}40`;
  return (
    <span className="emblem-stage" style={{ width: size, height: size, ['--glow' as string]: glow }}>
      <RankEmblem tier={tier} size={Math.round(size * 0.72)} label={label} />
    </span>
  );
}
