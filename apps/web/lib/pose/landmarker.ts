// On-device pose model for the web (MediaPipe Pose Landmarker, BlazePose "lite").
// Loaded only when the user taps Start, from our own site (/pose/, see scripts/pose-assets.mjs).
// Video frames go to the model in this tab and nowhere else; only the 33 landmark points come out.
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import { referee } from '@pr/core';
import { BLAZEPOSE_NAMES, flatten } from './names';

export type Pose = { landmarker: PoseLandmarker; delegate: 'GPU' | 'CPU' };

export async function loadPose(): Promise<Pose> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const files = await FilesetResolver.forVisionTasks('/pose');
  const make = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/pose/pose_landmarker_lite.task', delegate },
    runningMode: 'VIDEO',
    numPoses: 1, // one person: a second body in view is a pose jump for the anti-cheat, not a second athlete
  });
  // GPU (WebGL) is several times faster on phones; some browsers refuse it, so fall back to CPU.
  try { return { landmarker: await make('GPU'), delegate: 'GPU' }; }
  catch { return { landmarker: await make('CPU'), delegate: 'CPU' }; }
}

/** One video frame -> a referee Frame (null when no person is found). `t` = ms, rising. */
export function detect(pose: Pose, video: HTMLVideoElement, t: number): referee.Frame | null {
  const res = pose.landmarker.detectForVideo(video, t);
  const marks = res.landmarks[0];
  if (!marks) return { t, j: {} }; // nobody in view: an empty frame, so the anti-cheat sees "out of frame"
  return referee.fromFlat(flatten(marks), BLAZEPOSE_NAMES, video.videoWidth / video.videoHeight, t);
}
