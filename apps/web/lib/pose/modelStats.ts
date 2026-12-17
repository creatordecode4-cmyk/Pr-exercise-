// Debug numbers for the pose model (pure, unit-tested).

/** @mediapipe/tasks-vision version in package.json (a unit test keeps the two in step). Debug display only. */
export const TASKS_VISION_VERSION = '1.4.0';
/** Median and 95th percentile of a list of times (ms, rounded); [0, 0] for none. */
export function msPercentiles(xs: readonly number[]): [number, number] {
  if (!xs.length) return [0, 0];
  const s = [...xs].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
  return [Math.round(at(0.5)), Math.round(at(0.95))];
}
