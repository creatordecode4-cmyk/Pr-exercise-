// "Wrong count?": a small plain-text report the user can share from the result screen, if they choose to.
// No video, no pictures, no landmarks of the face, no name, no account or session id: the phone and app versions, the
// referee version, the camera speed and every rep's verdict and reason. Pure: the phone fills in the facts.
import type { SlowCause } from './fps.ts';
import type { RepEvent } from './types.ts';

export type CountReport = {
  exerciseId: string;
  /** solo set, practice vs BOT, or a ranked battle. */
  mode: 'solo' | 'bot' | 'battle';
  refereeVersion: string;
  appVersion: string;
  /** e.g. "realme RMX3381". */
  phone: string;
  /** e.g. "Android 13". */
  os: string;
  fps: { avg: number | null; min: number | null };
  /** Pose model in this build (lite / full / heavy) and why the camera was slow during the set, if it was. */
  poseModel?: string;
  slow?: SlowCause | null;
  reps: readonly RepEvent[];
  /** Time counting was paused (facing the camera), ms. */
  pausedMs?: number;
};

/** The most reps listed (a 60 s set is far below this); the totals line still counts them all. */
export const REPORT_MAX_REPS = 200;
const MODE = { solo: 'solo set', bot: 'practice vs BOT', battle: 'ranked battle' } as const;
const SLOW: Record<SlowCause, string> = { hot: 'phone was hot', saver: 'battery saver on', slow: 'slow phone' };
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);

export function buildCountReport(r: CountReport): string {
  const counted = r.reps.filter((x) => x.valid).length;
  const fps = (v: number | null) => (v === null ? '?' : String(Math.round(v)));
  const lines = [
    'PR Exercise: wrong count report',
    'Only the facts below: no video, no pictures, no name, no account.',
    '',
    `Exercise: ${oneLine(r.exerciseId)} (${MODE[r.mode]})`,
    `Counted: ${counted} of ${r.reps.length} attempts`,
    `Referee: ${oneLine(r.refereeVersion)} · App: ${oneLine(r.appVersion)}`,
    `Phone: ${oneLine(r.phone) || 'unknown'} · ${oneLine(r.os) || 'unknown OS'}`,
    `Camera speed: average ${fps(r.fps.avg)} fps, lowest ${fps(r.fps.min)} fps${r.slow ? ` (${SLOW[r.slow]})` : ''}${r.poseModel ? ` · model ${oneLine(r.poseModel)}` : ''}`,
  ];
  if (r.pausedMs) lines.push(`Not counting (facing the camera): ${Math.round(r.pausedMs / 1000)} s`);
  lines.push('', 'Reps:');
  for (const x of r.reps.slice(0, REPORT_MAX_REPS)) {
    const at = x.at_ms === undefined ? '' : ` at ${(x.at_ms / 1000).toFixed(1)} s`;
    const angles = Object.entries(x.angles).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ');
    lines.push(`#${x.rep_no}${at}: ${x.valid ? 'counted' : 'not counted'}${x.reason ? ` · ${oneLine(x.reason)}` : ''} · form ${Math.round(x.form_score * 100)}%${angles ? ` · ${angles}` : ''}`);
  }
  if (r.reps.length > REPORT_MAX_REPS) lines.push(`(${r.reps.length - REPORT_MAX_REPS} more not listed)`);
  if (!r.reps.length) lines.push('(no attempts seen)');
  lines.push('', 'What did you count? Write it here:');
  return lines.join('\n');
}
