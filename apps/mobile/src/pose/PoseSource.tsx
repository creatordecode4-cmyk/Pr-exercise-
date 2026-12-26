// Camera + on-device pose model (MediaPipe BlazePose via react-native-pose-detection).
// Needs a development build: Expo Go has no native pose code. See README "AI referee: dev build".
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { JOINT_NAMES, PoseCamera, addLogListener, useCameraPermission, type LogEntry, type PoseCameraRef } from 'react-native-pose-detection';
import { CAMERA_ATTEMPTS, cameraReport, keepLast, referee, retryCamera, type CameraFailure } from '@pr/core';
import { Button } from '../components/Button';
import { color, space, type } from '../theme';
import type { PoseSourceHandle, PoseSourceProps, SourceInfo } from './types';

export const PoseSource = forwardRef<PoseSourceHandle, PoseSourceProps>(function PoseSource(
  { style, detecting, onFrame, onInfo, onFatal, targetFps, light = false, nativeOverlay, children },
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
  const handling = useRef(false);
  // Camera speed as this screen receives results (Date.now, not the library's timestamps, whose unit is not checked).
  const meter = useRef(referee.NEW_FPS_METER);

  useImperativeHandle(ref, () => ({
    speed: () => {
      const s = cam.current?.getState();
      return s ? { fps: s.fps, limitedBy: s.limitedBy } : null;
    },
    fpsStats: () => referee.fpsStats(meter.current),
    resetFps: () => { meter.current = referee.NEW_FPS_METER; },
    engine: async () => {
      const p = await cam.current?.getProfile();
      return p ? `${p.resolved.delegate}, ${p.p50InferenceMs > 0 ? `${Math.round(p.p50InferenceMs)} ms a picture` : 'not measured yet'}` : null;
    },
    flip: () => void cam.current?.switchCamera(),
  }));

  // The library buffers log lines and flushes them every 250 ms. The camera's own `onLog` stops when it
  // unmounts, and the unsent lines (the detector's failure reasons) were lost: the report's "Log:" was empty.
  // The global listener lives as long as this screen, and keeps the library's log stream open across re-mounts.
  useEffect(() => {
    const sub = addLogListener((entries) => { logs.current = keepLast(logs.current, entries.map(logLine), 40); });
    return () => sub.remove();
  }, []);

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
    if (handling.current) return;
    handling.current = true;
    failures.current.push({ attempt, code, message });
    // Keep this camera mounted until the log lines written just before the error have been flushed.
    setTimeout(() => {
      handling.current = false;
      if (retryCamera(attempt, code)) {
        setAttempt(attempt + 1);
        return;
      }
      const report = cameraReport({ failures: failures.current, logs: logs.current, device: deviceLine() });
      setFatal(report);
      onFatal?.(report);
    }, LOG_SETTLE_MS);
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
        // `light`: 'auto' would open the preview at 1080p on a phone with 6 GB or more and copy an 854x480 picture for every run.
        resolution={light ? '720p' : 'auto'}
        analysisResolution={light ? '360p' : settings.analysisResolution}
        // Native only paces the model with this; the camera and the detector are not restarted.
        targetFps={targetFps ?? 'auto'}
        // The detector's own steps (which delegate failed, and why) arrive only as log lines.
        logLevel={{ detector: 'info', camera: 'warn', engine: 'warn' }}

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
          meter.current = referee.stepFps(meter.current, Date.now());
          if (i) onFrame(referee.fromFlat(p.landmarks, JOINT_NAMES, i.aspect, p.timestamp));
        }}
      />
      {children}
    </View>
  );
});

/** Two library flushes (250 ms each) and a margin. */
const LOG_SETTLE_MS = 600;

function logLine(e: LogEntry): string {
  const data = e.data ? ` ${JSON.stringify(e.data)}` : '';
  return `${e.level} ${e.category}: ${e.message}${data}`;
}

/** Phone and app facts for the copied report. No account data. */
function deviceLine(): string {
  const c = Platform.constants as { Brand?: string; Model?: string; Manufacturer?: string };
  const phone = [c.Manufacturer ?? c.Brand, c.Model].filter(Boolean).join(' ') || 'unknown phone';
  const model = (Constants.expoConfig?.extra as { poseModel?: string } | undefined)?.poseModel ?? '?';
  return `${Platform.OS} ${String(Platform.Version)}, ${phone}, app ${Constants.expoConfig?.version ?? '?'}, pose model ${model}`;
}

function Notice({ text, action, style }: { text: string; action?: { label: string; onPress: () => void }; style?: PoseSourceProps['style'] }) {
  return (
    <View style={[{ justifyContent: 'center', alignItems: 'center', padding: space.xl, gap: space.lg, backgroundColor: '#000' }, style]}>
      <Text style={[type.body, { textAlign: 'center', color: color.camMuted }]}>{text}</Text>
      {action && <Button label={action.label} onPress={action.onPress} />}
    </View>
  );
}
