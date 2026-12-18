// Camera + on-device pose model (MediaPipe BlazePose via react-native-pose-detection).
// Needs a development build: Expo Go has no native pose code. See README "AI referee: dev build".
import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { JOINT_NAMES, PoseCamera, useCameraPermission, type LogEntry, type PoseCameraRef } from 'react-native-pose-detection';
import { CAMERA_ATTEMPTS, cameraReport, keepLast, referee, retryCamera, type CameraFailure } from '@pr/core';
import { Button } from '../components/Button';
import { color, space, type } from '../theme';
import type { PoseSourceHandle, PoseSourceProps, SourceInfo } from './types';

export const PoseSource = forwardRef<PoseSourceHandle, PoseSourceProps>(function PoseSource(
  { style, detecting, onFrame, onInfo, onFatal, nativeOverlay, children },
  ref,
) {
  const perm = useCameraPermission();
  const cam = useRef<PoseCameraRef>(null);
  const info = useRef<SourceInfo | null>(null);
  // Which CAMERA_ATTEMPTS entry runs. A new value re-mounts PoseCamera (key), so the library starts fresh.
  const [attempt, setAttempt] = useState(0);
  const failures = useRef<CameraFailure[]>([]);
  const logs = useRef<string[]>([]);
  const [fatal, setFatal] = useState<string | null>(null);

  useImperativeHandle(ref, () => ({
    fps: () => cam.current?.getState().fps ?? null,
    flip: () => void cam.current?.switchCamera(),
  }));

  if (perm.error) {
    return <Notice style={style} text="This build has no camera module. The AI referee needs a development build (npm run android / ios in apps/mobile), not Expo Go." />;
  }
  if (!perm.granted) {
    return (
      <Notice
        style={style}
        text={perm.pending ? 'Asking for camera access…' : 'The AI referee needs the camera. Video stays on your phone; only rep results are saved.'}
        action={perm.pending ? undefined : perm.canAskAgain
          ? { label: 'Allow camera', onPress: () => void perm.request() }
          : { label: 'Open settings', onPress: () => void Linking.openSettings() }}
      />
    );
  }
  // The screen shows the error over everything (onFatal); without it, show the whole text here.
  if (fatal) return onFatal ? <View style={[{ backgroundColor: '#000' }, style]} /> : <Notice style={style} text={fatal} />;

  const settings = CAMERA_ATTEMPTS[attempt]!;
  const onError = (code: string, message: string) => {
    failures.current.push({ attempt, code, message });
    if (retryCamera(attempt, code)) {
      setAttempt(attempt + 1);
      return;
    }
    const report = cameraReport({ failures: failures.current, logs: logs.current, device: deviceLine() });
    setFatal(report);
    onFatal?.(report);
  };

  const setInfo = (next: SourceInfo) => {
    info.current = next;
    onInfo(next);
  };

  return (
    <View style={[{ overflow: 'hidden', backgroundColor: '#000' }, style]}>
      <PoseCamera
        key={attempt}
        ref={cam}
        style={StyleSheet.absoluteFill}
        facing="front"
        delegate={settings.delegate}
        analysisResolution={settings.analysisResolution}
        // The detector's own steps (which delegate failed, and why) arrive only as log lines.
        logLevel={{ detector: 'info', camera: 'warn', engine: 'warn' }}
        onLog={(entries) => { logs.current = keepLast(logs.current, entries.map(logLine), 40); }}
        detection={detecting}
        data={{ mode: 'live', landmarks: true }}
        overlay={nativeOverlay ? { color: color.accent } : false}
        onReady={(e) => {
          // Landmarks are upright. The app is portrait-only, so the upright image is the taller way round.
          // UNVERIFIED on a device: whether analysisResolution is reported upright or sensor-rotated.
          // min/max makes either case give the portrait aspect.
          const { width, height } = e.analysisResolution;
          setInfo({ aspect: Math.min(width, height) / Math.max(width, height), mirrored: e.facing === 'front' });
        }}
        onCameraChange={(e) => info.current && setInfo({ ...info.current, mirrored: e.facing === 'front' })}
        onError={(e) => e.fatal && onError(e.code, e.message)}
        onPose={(p) => {
          const i = info.current;
          if (i) onFrame(referee.fromFlat(p.landmarks, JOINT_NAMES, i.aspect, p.timestamp));
        }}
      />
      {children}
    </View>
  );
});

function logLine(e: LogEntry): string {
  const data = e.data ? ` ${JSON.stringify(e.data)}` : '';
  return `${e.level} ${e.category}: ${e.message}${data}`;
}

/** Phone and app facts for the copied report. No account data. */
function deviceLine(): string {
  const c = Platform.constants as { Brand?: string; Model?: string; Manufacturer?: string };
  const phone = [c.Manufacturer ?? c.Brand, c.Model].filter(Boolean).join(' ') || 'unknown phone';
  return `${Platform.OS} ${String(Platform.Version)}, ${phone}, app ${Constants.expoConfig?.version ?? '?'}`;
}

function Notice({ text, action, style }: { text: string; action?: { label: string; onPress: () => void }; style?: PoseSourceProps['style'] }) {
  return (
    <View style={[{ justifyContent: 'center', alignItems: 'center', padding: space.xl, gap: space.lg, backgroundColor: '#000' }, style]}>
      <Text style={[type.body, { textAlign: 'center', color: color.muted }]}>{text}</Text>
      {action && <Button label={action.label} onPress={action.onPress} />}
    </View>
  );
}
