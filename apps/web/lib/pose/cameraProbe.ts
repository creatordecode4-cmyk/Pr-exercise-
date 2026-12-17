// ?debug=1 only: "Camera report". What this phone's camera can do for a close / low phone: the zoom range (a
// minimum under 1 = an ultra-wide view through the same camera), the cameras listed, the resolution and shape.
// Tapping it may set the zoom to its minimum and asks for 4:3 (both debug only); nothing in counting depends on it.
// The report is copied as text by the user: camera ids are cut to 8 characters, no other personal data.

export type ZoomCaps = { min: number; max: number; step?: number } | null;

/** Zoom to try: the minimum when it is under 1 and not already set, else null. */
export function zoomPlan(caps: ZoomCaps, current: number | null): number | null {
  if (!caps || !Number.isFinite(caps.min) || caps.min >= 1) return null;
  if (current !== null && Math.abs(current - caps.min) < 1e-3) return null;
  return caps.min;
}

/** Did the view get wider? The body got smaller in the picture (torso length, picture heights) by WIDER share. */
export const WIDER = 0.05;
export function widened(before: number | null, after: number | null): 'yes' | 'no' | 'unknown' {
  if (before === null || after === null || before <= 0) return 'unknown';
  return after < before * (1 - WIDER) ? 'yes' : 'no';
}

export type ProbeReport = {
  zoom: ZoomCaps; zoomBefore: number | null; zoomAfter: number | null; widened: 'yes' | 'no' | 'unknown';
  torsoBefore: number | null; torsoAfter: number | null;
  cameras: { id: string; label: string }[];
  width: number; height: number; askedFourThree: boolean; facing: string;
  errors: string[];
};

const r3 = (v: number | null) => (v === null ? '-' : String(Math.round(v * 1000) / 1000));

export function probeText(r: ProbeReport): string {
  return [
    'PR Exercise camera report (debug)',
    `facing: ${r.facing}`,
    `picture: ${r.width}x${r.height} (${r.height ? r3(r.width / r.height) : '-'})${r.askedFourThree ? ', asked for 4:3' : ''}`,
    `zoom range: ${r.zoom ? `${r3(r.zoom.min)} to ${r3(r.zoom.max)}` : 'not offered'}`,
    `zoom: ${r3(r.zoomBefore)} -> ${r3(r.zoomAfter)}, view wider: ${r.widened} (torso ${r3(r.torsoBefore)} -> ${r3(r.torsoAfter)})`,
    `cameras (${r.cameras.length}): ${r.cameras.map((c) => `${c.id} ${c.label || '(no label)'}`).join('; ') || '-'}`,
    ...(r.errors.length ? [`errors: ${r.errors.join('; ')}`] : []),
  ].join('\n');
}


/**
 * Runs the probe on the live track. `torso()` = the body's current torso length in the picture (null = none seen);
 * it is read before, and WAIT_MS after, the zoom change.
 */
export async function probeCamera(track: MediaStreamTrack, facing: string, torso: () => number | null, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<ProbeReport> {
  const errors: string[] = [];
  // zoom is not in TypeScript's MediaTrackCapabilities yet (Chrome has it).
  const caps = (typeof track.getCapabilities === 'function' ? track.getCapabilities() : {}) as Record<string, unknown>;
  const z = caps.zoom as { min: number; max: number; step?: number } | undefined;
  const zoom: ZoomCaps = z && typeof z.min === 'number' ? { min: z.min, max: z.max, step: z.step } : null;
  const zoomOf = () => { const v = (track.getSettings() as { zoom?: number }).zoom; return typeof v === 'number' ? v : null; };
  const zoomBefore = zoomOf(), torsoBefore = torso();
  const plan = zoomPlan(zoom, zoomBefore);
  if (plan !== null) {
    try { await track.applyConstraints({ advanced: [{ zoom: plan } as MediaTrackConstraintSet] }); await wait(1500); } catch (e) { errors.push(`zoom: ${(e as Error).name}`); }
  }
  let askedFourThree = false;
  try { await track.applyConstraints({ ...track.getConstraints(), aspectRatio: { ideal: 4 / 3 } }); askedFourThree = true; } catch (e) { errors.push(`4:3: ${(e as Error).name}`); }
  const torsoAfter = plan !== null ? torso() : torsoBefore;
  let cameras: { id: string; label: string }[] = [];
  try {
    cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').map((d) => ({ id: d.deviceId.slice(0, 8), label: d.label }));
  } catch (e) { errors.push(`devices: ${(e as Error).name}`); }
  const s = track.getSettings();
  return {
    zoom, zoomBefore, zoomAfter: zoomOf(), widened: plan === null ? 'unknown' : widened(torsoBefore, torsoAfter), torsoBefore, torsoAfter,
    cameras, width: s.width ?? 0, height: s.height ?? 0, askedFourThree, facing, errors,
  };
}
