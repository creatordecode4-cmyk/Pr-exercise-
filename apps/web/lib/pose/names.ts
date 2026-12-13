// Pure helpers for the web pose layer (no MediaPipe, no DOM), so they can be unit-tested.

/** The 33 BlazePose landmarks in model output order (MediaPipe names; "left" = the person's left). */
export const BLAZEPOSE_NAMES = [
  'nose', 'leftEyeInner', 'leftEye', 'leftEyeOuter', 'rightEyeInner', 'rightEye', 'rightEyeOuter', 'leftEar', 'rightEar',
  'mouthLeft', 'mouthRight', 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist',
  'leftPinky', 'rightPinky', 'leftIndex', 'rightIndex', 'leftThumb', 'rightThumb', 'leftHip', 'rightHip',
  'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle', 'leftHeel', 'rightHeel', 'leftFootIndex', 'rightFootIndex',
] as const;

type Mark = { x: number; y: number; z: number; visibility?: number };

/** Model landmarks -> the flat [x, y, z, visibility] list the shared referee reads (referee.fromFlat). */
export function flatten(marks: readonly Mark[]): number[] {
  const out: number[] = [];
  for (const m of marks) out.push(m.x, m.y, m.z, m.visibility ?? 0);
  return out;
}

/** A plain sentence for why the camera did not start. `e` is what getUserMedia threw. */
export function cameraError(e: unknown, secure: boolean): string {
  if (!secure) return 'The camera only works on a secure (https) page.';
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access was blocked. Allow the camera for this site in your browser settings, then tap Start again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No front camera found on this device.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is busy in another app. Close it and tap Start again.';
  if (name === 'NoMediaDevices') return 'This browser cannot use the camera. Try Chrome or Safari.';
  return 'The camera did not start. Tap Start to try again.';
}
