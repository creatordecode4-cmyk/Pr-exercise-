'use client';
// "How to place the phone": an animated 2D guide (SVG, no video, no library). Two pictures side by side, each what
// the PHONE sees: from the side (best accuracy) and from the front (works too), a stick figure doing the exercise,
// and under each a small plan from above (where the phone stands, which way you face). Shown before the set, from
// the "How to place the phone" button, and on its own when counting can't start or keeps failing (instead of a red
// error). Respects prefers-reduced-motion: then the figure stands still with a faint "bottom" pose behind it.
import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { GUIDE_TEXT, guideViews, keyframes, pointsAttr, pose, toSvg, type GuideKind, type GuideView } from '../../lib/referee/placement';

const motionQuery = () => window.matchMedia('(prefers-reduced-motion: reduce)');
const subscribeMotion = (cb: () => void) => { const q = motionQuery(); q.addEventListener('change', cb); return () => q.removeEventListener('change', cb); };
/** true when the user asked for less motion (and during the static build, so nothing animates before hydration). */
export const useReducedMotion = () => useSyncExternalStore(subscribeMotion, () => motionQuery().matches, () => true);

const DUR = '2.6s';
/** Ease in and out of each half of the movement. */
const SPLINES = '0.45 0 0.55 1;0.45 0 0.55 1;0.45 0 0.55 1;0.45 0 0.55 1';

/** Layout of the "screen" per exercise: squats are filmed upright (portrait), push-ups sideways (landscape). */
type Views<T> = { side: T; front: T; back?: T };
const FRAME: Record<GuideKind, { w: number; h: number; at: Views<[number, number]>; scale: Views<number> }> = {
  squat: { w: 100, h: 150, at: { side: [44, 138], front: [50, 138] }, scale: { side: 82, front: 82 } },
  pushup: { w: 160, h: 96, at: { side: [128, 84], front: [80, 84] }, scale: { side: 82, front: 105 } },
  // back: the "Behind you, low" picture (lib/referee/placement.ts pullupBackLowPose), already in picture units.
  pullup: { w: 100, h: 150, at: { side: [50, 142], front: [50, 142], back: [50, 144] }, scale: { side: 58, front: 58, back: 58 } },
  dip: { w: 100, h: 150, at: { side: [50, 142], front: [50, 142] }, scale: { side: 68, front: 68 } },
  lunge: { w: 100, h: 150, at: { side: [50, 138], front: [50, 138] }, scale: { side: 70, front: 76 } },
};
const DOING: Record<GuideKind, string> = { squat: 'squatting', pushup: 'doing push-ups', pullup: 'doing pull-ups', dip: 'doing dips', lunge: 'lunging' };

function Figure({ kind, view, still }: { kind: GuideKind; view: GuideView; still: boolean }) {
  const f = FRAME[kind];
  const at = f.at[view] ?? f.at.front, scale = f.scale[view] ?? f.scale.front;
  const k = keyframes(kind, view, at, scale);
  const ghost = pose(kind, view, 1);
  const head = toSvg(k.still.head, at, scale);
  const r = 0.1 * scale;
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {still && (
        <g stroke="var(--cyan-text)" strokeOpacity=".3" strokeWidth="4">
          {ghost.lines.map((l, i) => <polyline key={i} points={pointsAttr(l.map((p) => toSvg(p, at, scale)))} />)}
          <circle cx={toSvg(ghost.head, at, scale)[0]} cy={toSvg(ghost.head, at, scale)[1]} r={r} />
        </g>
      )}
      <g stroke="var(--cyan-text)" strokeWidth="5">
        {k.still.lines.map((l, i) => (
          <polyline key={i} points={pointsAttr(l.map((p) => toSvg(p, at, scale)))}>
            {!still && <animate attributeName="points" dur={DUR} repeatCount="indefinite" values={k.lines[i]} calcMode="spline" keyTimes="0;0.25;0.5;0.75;1" keySplines={SPLINES} />}
          </polyline>
        ))}
        <circle cx={head[0]} cy={head[1]} r={r} fill="var(--cyan-text)">
          {!still && <animate attributeName="cx" dur={DUR} repeatCount="indefinite" values={k.headX} calcMode="spline" keyTimes="0;0.25;0.5;0.75;1" keySplines={SPLINES} />}
          {!still && <animate attributeName="cy" dur={DUR} repeatCount="indefinite" values={k.headY} calcMode="spline" keyTimes="0;0.25;0.5;0.75;1" keySplines={SPLINES} />}
        </circle>
      </g>
    </g>
  );
}

/** Seen from above: the phone at the bottom looking up at you; the arrow is the way you face. */
function Plan({ view, kind }: { view: GuideView; kind: GuideKind }) {
  const lying = kind === 'pushup';
  if (view === 'back') {
    // The phone on the floor BEHIND you, tilted up: you face away from it (arrow away from the phone).
    return (
      <svg className="pg-plan" viewBox="0 0 120 54" aria-hidden="true">
        <path d="M60 48 L22 6 H98 Z" fill="var(--primary)" fillOpacity=".08" stroke="var(--primary)" strokeOpacity=".4" strokeDasharray="3 3" />
        <rect x="52" y="46" width="16" height="6" rx="2" fill="var(--primary)" />
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <path d="M40 10 H80" strokeOpacity=".6" />
          <ellipse cx="60" cy="18" rx="10" ry="4" />
          <path d="M60 14 V4 M56 8 L60 4 L64 8" />
        </g>
        <text x="96" y="40" fontSize="9" fontWeight="700" fill="currentColor" textAnchor="middle">1.5–2 m</text>
      </svg>
    );
  }
  return (
    <svg className="pg-plan" viewBox="0 0 120 54" aria-hidden="true">
      <path d="M60 48 L16 6 H104 Z" fill="var(--primary)" fillOpacity=".08" stroke="var(--primary)" strokeOpacity=".4" strokeDasharray="3 3" />
      <rect x="52" y="46" width="16" height="6" rx="2" fill="var(--primary)" />
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
        {lying
          ? (view === 'side' ? <path d="M30 16 H86" strokeWidth="5" /> : <path d="M60 4 V30" strokeWidth="5" />)
          : <ellipse cx="60" cy="16" rx={view === 'side' ? 4 : 10} ry={view === 'side' ? 10 : 4} />}
        {lying
          ? <circle cx={view === 'side' ? 92 : 60} cy={view === 'side' ? 16 : 34} r="4" fill="currentColor" />
          : <path d={view === 'side' ? 'M66 16 H80 M76 12 L80 16 L76 20' : 'M60 22 V34 M56 30 L60 34 L64 30'} />}
      </g>
      <text x="96" y="40" fontSize="9" fontWeight="700" fill="currentColor" textAnchor="middle">≈ 2 m</text>
    </svg>
  );
}

function Panel({ kind, view, still }: { kind: GuideKind; view: GuideView; still: boolean }) {
  const f = FRAME[kind];
  const t = GUIDE_TEXT[kind];
  const label = view === 'side'
    ? `Side view: the phone sees you side-on, ${DOING[kind]}. ${t.side}`
    : view === 'back' ? `Behind you, low: the phone on the floor behind you looks up at your back, ${DOING[kind]}. ${t.back ?? ''}`
    : `Front view: you face the phone, ${DOING[kind]}. ${t.front}`;
  return (
    <figure className={`pg-panel${view === 'back' ? ' pg-wide' : ''}`}>
      <figcaption className="pg-cap">
        <strong>{view === 'side' ? 'Side view' : view === 'back' ? 'Behind you, low' : 'Front view'}</strong>
        {view === 'side' ? <span className="pg-best">Best accuracy</span> : <span className="muted small">Works too</span>}
      </figcaption>
      <svg className={`pg-screen pg-${kind}`} viewBox={`0 0 ${f.w + 8} ${f.h + 8}`} role="img" aria-label={label}>
        <rect x="1" y="1" width={f.w + 6} height={f.h + 6} rx="10" fill="var(--surface-2, rgba(0,0,0,.25))" stroke="currentColor" strokeOpacity=".35" strokeWidth="2" />
        <g transform="translate(4 4)">
          <path d={`M6 ${f.at.side[1]} H${f.w - 6}`} stroke="currentColor" strokeOpacity=".35" strokeWidth="1.5" />
          <Figure kind={kind} view={view} still={still} />
        </g>
      </svg>
      <Plan view={view} kind={kind} />
      <p className="muted small pg-note">{view === 'side' ? t.side : view === 'back' ? t.back : t.front}</p>
    </figure>
  );
}

const TIPS = ['Keep the phone still', 'Keep your whole body in view', 'Fitted clothes help'] as const;

/** The guide itself: both views and the three tips. `reason`: why counting can't start (shown first, calm). */
export function PlacementGuide({ kind, reason, titleId }: { kind: GuideKind; reason?: string | null; titleId?: string }) {
  const still = useReducedMotion();
  return (
    <div className="pg">
      {reason && <p className="pg-reason" role="status">{reason}</p>}
      <p className="pg-distance" id={titleId}>{GUIDE_TEXT[kind].distance}</p>
      <div className="pg-panels">
        {guideViews(kind).map((v) => <Panel key={v} kind={kind} view={v} still={still} />)}
      </div>
      <ul className="pg-tips">{TIPS.map((x) => <li key={x}>{x}</li>)}</ul>
    </div>
  );
}

/** The guide in a modal dialog (the "How to place the phone" button). Native <dialog>: focus stays inside, Esc closes. */
export function PlacementDialog({ kind, open, onClose }: { kind: GuideKind; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="pg-dialog card" aria-labelledby={`${id}-t`} onClose={onClose} onCancel={onClose}>
      <h3 id={`${id}-t`} style={{ margin: 0 }}>How to place the phone</h3>
      {open && <PlacementGuide kind={kind} />}
      <button type="button" className="primary" onClick={onClose} autoFocus>Got it</button>
    </dialog>
  );
}

/**
 * Shown over the camera on its own when counting can't start or keeps failing for a few seconds (body out of the
 * picture, legs not seen): the calm "here is how" instead of a red error. The camera keeps running behind it.
 */
export function PlacementHelp({ kind, reason, onClose }: { kind: GuideKind; reason: string | null; onClose: () => void }) {
  const id = useId();
  return (
    <section className="pg-help card" aria-labelledby={`${id}-t`}>
      <div className="pg-help-head">
        <h3 id={`${id}-t`} style={{ margin: 0 }}>Can’t count yet: check the phone</h3>
        <button type="button" onClick={onClose}>Hide</button>
      </div>
      <PlacementGuide kind={kind} reason={reason} />
    </section>
  );
}
