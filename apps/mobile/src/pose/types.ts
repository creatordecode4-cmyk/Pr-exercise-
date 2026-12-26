import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { referee } from '@pr/core';

export type SourceInfo = {
  /** Upright image width / height. */
  aspect: number;
  /** Front camera: the preview is mirrored (landmarks are not). */
  mirrored: boolean;
};

export type PoseSourceProps = {
  style?: StyleProp<ViewStyle>;
  /** Run the pose model. Off = preview only. */
  detecting: boolean;
  onFrame: (frame: referee.Frame) => void;
  onInfo: (info: SourceInfo) => void;
  /**
   * The camera or pose model could not start, after one automatic retry on safer settings.
   * Gets the whole copyable report. The screen should show it above everything else.
   */
  onFatal?: (report: string) => void;
  /** Pose runs per second to ask for; undefined = as fast as the phone can (always so while reps are counted). */
  targetFps?: number;
  /** Less work for the phone: a smaller camera picture. The model looks at 256 x 256 points either way. Fixed for the mount. */
  light?: boolean;
  /** Dev: also draw the library's own skeleton, to check ours lines up. */
  nativeOverlay?: boolean;
  /** Drawn over the preview. */
  children?: ReactNode;
};

export type PoseSourceHandle = {
  /** Model runs per second over the last second, and what limits them; null if unknown. */
  speed(): referee.CameraSpeed | null;
  /** Pose results per second measured on this phone since the last resetFps: average and lowest second. */
  fpsStats(): referee.FpsStats;
  /** Start measuring again (each set gets its own numbers). */
  resetFps(): void;
  /** Where the pose model runs and its time per picture ("GPU, 62 ms"), for the setup tips; null = unknown. */
  engine(): Promise<string | null>;
  flip(): void;
};
