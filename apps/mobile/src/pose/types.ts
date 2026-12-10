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
  /** Dev: also draw the library's own skeleton, to check ours lines up. */
  nativeOverlay?: boolean;
  /** Drawn over the preview. */
  children?: ReactNode;
};

export type PoseSourceHandle = {
  /** Model results per second over the last second; null if unknown. */
  fps(): number | null;
  flip(): void;
};
