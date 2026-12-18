// What the phone camera does when the pose model fails to start, and the error text people can copy.
// Pure: the phone app (PoseSource) holds the state; this decides and formats.

/** The settings one camera start uses. Values are react-native-pose-detection's own prop values. */
export type CameraAttempt = {
  delegate: 'auto' | 'cpu';
  analysisResolution: 'auto' | '360p';
};

/**
 * First the library's defaults (auto = CPU first, then the GPU), then once more on the CPU alone
 * at the smallest analysis size. The model itself can't change at run time: the build ships one.
 */
export const CAMERA_ATTEMPTS: readonly CameraAttempt[] = [
  { delegate: 'auto', analysisResolution: 'auto' },
  { delegate: 'cpu', analysisResolution: '360p' },
];

/** Errors another start can't fix: the user said no, the build has no model, or our props are wrong. */
const NO_RETRY = new Set(['PERMISSION_DENIED', 'MODEL_NOT_FOUND', 'INVALID_CONFIG']);

/** After attempt `index` failed with `code`: try the next settings, or give up and show the error. */
export function retryCamera(index: number, code: string): boolean {
  return index + 1 < CAMERA_ATTEMPTS.length && !NO_RETRY.has(code);
}

export type CameraFailure = { attempt: number; code: string; message: string };

export type CameraReport = {
  failures: readonly CameraFailure[];
  /** Recent library log lines, oldest first. */
  logs: readonly string[];
  /** App and phone facts, e.g. "Android 14, Pixel 7, app 1.0.0". No account data. */
  device: string;
};

/** The whole text shown on the error screen and copied: every failure, every setting, the log. */
export function cameraReport({ failures, logs, device }: CameraReport): string {
  const lines = ['Camera could not start', device, ''];
  for (const f of failures) {
    const a = CAMERA_ATTEMPTS[f.attempt];
    const how = a ? `delegate ${a.delegate}, analysis ${a.analysisResolution}` : 'unknown settings';
    lines.push(`Try ${f.attempt + 1} (${how}): ${f.code}`, f.message || '(no message)', '');
  }
  if (logs.length) lines.push('Log:', ...logs);
  return lines.join('\n').trim();
}

/** Keeps the last `max` items: a cheap ring for log lines. */
export function keepLast<T>(list: readonly T[], add: readonly T[], max: number): T[] {
  const next = [...list, ...add];
  return next.length > max ? next.slice(next.length - max) : next;
}
