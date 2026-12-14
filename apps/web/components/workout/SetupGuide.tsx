'use client';
// "Where to put the phone", shown before the camera starts. Steps come from the shared referee (setupGuide), the
// picture is drawn here. Asks to rotate the phone when the exercise needs landscape and the screen is upright.
import { referee } from '@pr/core';
import { useSyncExternalStore } from 'react';
import { guideKind } from '../../lib/referee/placement';
import { PlacementGuide } from './PlacementGuide';

const portraitQuery = () => window.matchMedia('(orientation: portrait)');
const subscribe = (cb: () => void) => { const q = portraitQuery(); q.addEventListener('change', cb); return () => q.removeEventListener('change', cb); };
/** true while the screen is taller than wide. false during the static build. */
export const usePortrait = () => useSyncExternalStore(subscribe, () => portraitQuery().matches, () => false);

export function RotateHint() {
  return (
    <p className="rotate-hint" role="status">
      <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="7" y="2" width="10" height="16" rx="2" /><path d="M20 15a8 8 0 0 1-8 7" /><path d="M20 19v-4h-4" />
      </svg>
      Rotate phone to landscape (sideways)
    </p>
  );
}

/**
 * Seen from above: the phone at the bottom looking up, the person across its view, side-on (lying for floor
 * exercises, standing otherwise). From above "side-on" is obvious: the body runs across the picture, not toward the phone.
 */
function Diagram({ posture }: { posture: referee.SetupGuide['posture'] }) {
  const floor = posture === 'floor';
  return (
    <figure className="setup-figure">
      <svg className="setup-diagram" viewBox="0 0 320 170" role="img"
        aria-label={floor
          ? 'Seen from above: the phone lies at the bottom, turned sideways, facing you about 2 metres away. You lie across its view, side-on, head at one side and feet at the other.'
          : 'Seen from above: the phone stands at the bottom, facing you about 2.5 metres away. You stand side-on, one shoulder toward the phone.'}>
        <defs>
          <marker id="sg-arrow" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L8 4 L0 8 z" fill="currentColor" />
          </marker>
        </defs>
        {/* what the camera sees */}
        <path d="M160 140 L20 14 H300 Z" fill="var(--primary)" fillOpacity=".08" stroke="var(--primary)" strokeOpacity=".35" strokeDasharray="4 4" />
        {/* phone, landscape: wide and thin from above */}
        <rect x="138" y="140" width="44" height="12" rx="3" fill="var(--primary)" />
        <text x="190" y="152" fontSize="11" fontWeight="700" fill="currentColor">phone, sideways</text>
        {/* distance */}
        <path d="M118 134 V62" stroke="currentColor" strokeWidth="1.5" markerEnd="url(#sg-arrow)" markerStart="url(#sg-arrow)" />
        <text x="112" y="102" fontSize="12" fontWeight="700" fill="currentColor" textAnchor="end">{floor ? '≈ 2 m' : '≈ 2.5 m'}</text>
        {/* person */}
        <g stroke="var(--cyan-text)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none">
          {floor ? (
            <>
              <circle cx="66" cy="46" r="10" />
              <path d="M78 46 H250" />
              <path d="M98 46 L100 32 M98 46 L100 60" />
              <path d="M250 46 L262 41 M250 46 L262 51" />
            </>
          ) : (
            <>
              <ellipse cx="160" cy="46" rx="9" ry="26" />
              <circle cx="160" cy="46" r="8" fill="var(--cyan-text)" />
              <path d="M172 46 H190" strokeWidth="3" markerEnd="url(#sg-arrow)" />
            </>
          )}
        </g>
        <text x="160" y={floor ? 24 : 92} fontSize="12" fontWeight="700" fill="currentColor" textAnchor="middle">
          {floor ? 'you, side-on: head to feet across the picture' : 'you, side-on: shoulder to the phone'}
        </text>
      </svg>
      <figcaption className="muted small">Seen from above</figcaption>
    </figure>
  );
}

export function SetupGuide({ rule }: { rule: referee.Exercise }) {
  const g = referee.setupGuide(rule);
  const portrait = usePortrait();
  const kind = guideKind(rule.id);
  return (
    <section className="card setup-guide" aria-labelledby="setup-title">
      <h3 id="setup-title" style={{ margin: 0 }}>Set up your phone</h3>
      {g.orientation === 'landscape' && portrait && <RotateHint />}
      {/* Squats and push-ups: the animated side / front guide. Other exercises: the plan from above (PART 2). */}
      {kind && <PlacementGuide kind={kind} />}
      <div className="setup-body">
        {!kind && <Diagram posture={g.posture} />}
        <ol className="setup-steps">{g.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      </div>
      {g.note && <p className="muted small" style={{ margin: 0 }}>{g.note}</p>}
    </section>
  );
}
