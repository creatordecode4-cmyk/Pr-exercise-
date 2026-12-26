// Web has no on-device pose model. The referee screen shows a notice instead.
// Test builds only (EXPO_PUBLIC_POSE_REPLAY=1): replays a recording from window.__POSE_REPLAY__ so the
// referee UI can be checked in a browser. These are recorded/synthetic landmarks, never shown as live.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Text, View } from 'react-native';
import { referee } from '@pr/core';
import { color, space, type } from '../theme';
import type { PoseSourceHandle, PoseSourceProps } from './types';

// `fatal`: a test-only camera failure report, to check the full-screen error view in a browser.
// `everyMs`: ms between replayed frames (default 50 = 20 fps; 100 = 10 fps, to check the slow-phone chip).
// `limitedBy`: the library's reason for that rate (default 'device').
// `window.__POSE_TARGET__`: the rate the screen asks for, so a check can read it.
type Replay = { aspect: number; frames: referee.Frame[]; fatal?: string; everyMs?: number; limitedBy?: referee.SpeedLimit };
const replay = (): Replay | null =>
  process.env.EXPO_PUBLIC_POSE_REPLAY === '1' ? ((globalThis as { __POSE_REPLAY__?: Replay }).__POSE_REPLAY__ ?? null) : null;

export const PoseSource = forwardRef<PoseSourceHandle, PoseSourceProps>(function PoseSource(
  { style, detecting, onFrame, onInfo, onFatal, targetFps, children },
  ref,
) {
  const at = useRef(0);
  const emit = useRef(onFrame);
  emit.current = onFrame;
  const meter = useRef(referee.NEW_FPS_METER);
  useImperativeHandle(ref, () => ({
    speed: () => {
      const now = replay();
      return now ? { fps: 1000 / (now.everyMs ?? 50), limitedBy: now.limitedBy ?? 'device' } : null;
    },
    fpsStats: () => referee.fpsStats(meter.current),
    resetFps: () => { meter.current = referee.NEW_FPS_METER; },
    engine: async () => null, // a replay runs no model
    flip: () => {},
  }));
  const r = replay();
  if (r) (globalThis as { __POSE_TARGET__?: number | 'auto' }).__POSE_TARGET__ = targetFps ?? 'auto';

  useEffect(() => {
    if (r?.fatal) onFatal?.(r.fatal);
    else if (r) onInfo({ aspect: r.aspect, mirrored: false });
  }, [r !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!r || !detecting) return;
    const id = setInterval(() => {
      const f = r.frames[at.current];
      if (!f) return;
      meter.current = referee.stepFps(meter.current, Date.now());
      emit.current(f);
      at.current++;
    }, r.everyMs ?? 50);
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
