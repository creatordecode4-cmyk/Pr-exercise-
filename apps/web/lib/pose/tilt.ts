// The phone's tilt from the motion sensor (DeviceOrientation), as the camera's pitch: degrees UP from level.
// Optional: the referee estimates the pitch from the body anyway (shown and logged only, it never decides a rep).
// Pure, so it is unit-tested; the component only listens to the event.

/**
 * beta: the browser's front-to-back tilt (90 = phone upright, less = leaning back with the screen up).
 * screenAngle: screen.orientation.angle (0 = portrait). facing: which camera is in use.
 * Portrait only: held sideways, beta no longer measures the camera's tilt (gamma does, with a sign that depends on
 * which way it is turned), so it says nothing rather than something wrong. null = no reading.
 */
export function cameraPitch(beta: number | null | undefined, screenAngle: number, facing: 'user' | 'environment'): number | null {
  if (beta === null || beta === undefined || !Number.isFinite(beta)) return null;
  if (((screenAngle % 360) + 360) % 360 !== 0) return null;
  // The front camera looks out of the screen: leaning the phone back (beta below 90) points it UP. The rear camera
  // looks the other way, so the same lean points it down.
  const up = facing === 'user' ? 90 - beta : beta - 90;
  return Math.round(Math.max(-90, Math.min(90, up)));
}

/**
 * iOS asks for permission before it sends orientation events, and only from a tap. This never asks: no permission =
 * no sensor reading (the body estimate is used). true = events can arrive without asking.
 */
export function tiltWithoutAsking(w: { DeviceOrientationEvent?: unknown } & Record<string, unknown>): boolean {
  const D = w.DeviceOrientationEvent as { requestPermission?: unknown } | undefined;
  return !!D && typeof D.requestPermission !== 'function';
}
