// Live "rep bar": where the user is in the current rep, 0 = deepest, 100 = full lockout.
// Driven by the same joint angle the rep counter uses (exercise.primary.measure), lightly smoothed.
// Pure and cheap: one angle per frame, no allocation beyond the smoothing buffer.
import { movingAverage, poseView } from './geometry.ts';
import type { Exercise, Fault, Frame, RepExercise } from './types.ts';

/** Degrees below the required depth that still fit on the bar, so "deeper than needed" has room to show. */
export const BAR_MARGIN_DEG = 20;
/** Frames averaged for the bar: less than the counter (5) so the bar feels instant. */
export const BAR_SMOOTHING = 3;

export type BarScale = {
  /** Primary angle (degrees) shown as 0. */
  low: number;
  /** Primary angle shown as 100 (the lockout angle). */
  high: number;
  /** Where the depth tick sits (0..100): a rep must reach at or below this to count. */
  tick: number;
};

/**
 * The angle a rep must reach to count: the fail limit of the depth fault that judges the primary angle's lowest
 * value (push-ups: elbow 100°), else the counter's own "bottom" threshold (squat depth is judged on hip height,
 * so its bar tick is the knee angle where the counter sees the bottom).
 */
export function requiredDepth(ex: RepExercise, faults: readonly Fault[] = ex.faults): number {
  // A depth fault on the primary angle (its own measure, or judged from the primary: squats with support checks).
  const depth = faults.find((f) => (f.measure === ex.primary.measure || f.fromPrimary) && f.stat === 'min' && f.bad === 'above');
  return depth ? depth.fail : ex.primary.bottom;
}

/** `faults`: the faults actually judged (engine faultsOf: the support spec's own with support checks on). */
export function barScale(ex: RepExercise, faults: readonly Fault[] = ex.faults): BarScale {
  const need = requiredDepth(ex, faults);
  const high = ex.primary.top;
  const low = Math.min(need, ex.primary.bottom) - BAR_MARGIN_DEG;
  return { low, high, tick: toPercent(need, low, high) };
}

/** Angle -> 0..100 on the bar. Outside the range clamps; a broken range or non-number gives null. */
export function toPercent(angleDeg: number, low: number, high: number): number {
  if (!Number.isFinite(angleDeg) || !(high > low)) return NaN;
  return Math.round(Math.max(0, Math.min(100, ((angleDeg - low) / (high - low)) * 100)));
}

export type BarReading = { value: number; tick: number };

/**
 * One bar per set. push(frame) returns the bar value, or null when the joints that drive it are not visible
 * (the screen then dims the bar instead of showing a guess). Hold exercises (plank) have no bar: returns null.
 */
export function createRepBar(ex: Exercise, faults?: readonly Fault[]) {
  if (ex.kind !== 'reps') return { scale: null, push: (_f: Frame): BarReading | null => null, fromAngle: (_a: number | null): BarReading | null => null };
  const scale = barScale(ex, faults);
  const smooth = movingAverage(BAR_SMOOTHING);
  const measure = ex.primary.track?.() ?? ex.primary.measure; // same bridging of hidden joints as the counter
  return {
    scale,
    push(frame: Frame): BarReading | null {
      const a = measure(poseView(frame));
      if (a === null || !Number.isFinite(a)) return null;
      const v = toPercent(smooth(a), scale.low, scale.high);
      return Number.isNaN(v) ? null : { value: v, tick: scale.tick };
    },
    /**
     * The bar from the angle the live session's counter uses (Live.debug[primary.name]): with any-angle or support
     * judging that is not the 2D side-view measure (a squat filmed from the front), so the bar follows the count.
     */
    fromAngle(a: number | null): BarReading | null {
      if (a === null || !Number.isFinite(a)) return null;
      const v = toPercent(smooth(a), scale.low, scale.high);
      return Number.isNaN(v) ? null : { value: v, tick: scale.tick };
    },
  };
}
