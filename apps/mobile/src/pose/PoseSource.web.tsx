// Web has no on-device pose model. The referee screen shows a notice instead.
// Test builds only (EXPO_PUBLIC_POSE_REPLAY=1): replays a recording from window.__POSE_REPLAY__ so the
// referee UI can be checked in a browser. These are recorded/synthetic landmarks, never shown as live.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Text, View } from 'react-native';
import type { referee } from '@pr/core';
import { color, space, type } from '../theme';
import type { PoseSourceHandle, PoseSourceProps } from './types';

// `fatal`: a test-only camera failure report, to check the full-screen error view in a browser.
type Replay = { aspect: number; frames: referee.Frame[]; fatal?: string };
const replay = (): Replay | null =>
  process.env.EXPO_PUBLIC_POSE_REPLAY === '1' ? ((globalThis as { __POSE_REPLAY__?: Replay }).__POSE_REPLAY__ ?? null) : null;

export const PoseSource = forwardRef<PoseSourceHandle, PoseSourceProps>(function PoseSource(
  { style, detecting, onFrame, onInfo, onFatal, children },
  ref,
) {
  const at = useRef(0);
  const emit = useRef(onFrame);
  emit.current = onFrame;
  useImperativeHandle(ref, () => ({ fps: () => null, flip: () => {} }));
  const r = replay();

  useEffect(() => {
    if (r?.fatal) onFatal?.(r.fatal);
    else if (r) onInfo({ aspect: r.aspect, mirrored: false });
  }, [r !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!r || !detecting) return;
    const id = setInterval(() => {
      const f = r.frames[at.current];
      if (!f) return;
      emit.current(f);
      at.current++;
    }, 50);
    return () => clearInterval(id);
  }, [detecting, r !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!r) {
    return (
      <View style={[{ justifyContent: 'center', alignItems: 'center', padding: space.xl, backgroundColor: '#000' }, style]}>
        <Text style={[type.body, { textAlign: 'center', color: color.camMuted }]}>
          The AI referee runs on your phone's camera. Open the mobile app to train with it.
        </Text>
      </View>
    );
  }
  return <View style={[{ backgroundColor: '#111' }, style]}>{children}</View>;
});
