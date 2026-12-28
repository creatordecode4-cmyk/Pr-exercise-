// The full-screen timer of one timed set. It covers the screen, so only one can run. It ends in one of two ways:
// the time is up (vibrates, onDone) or it is stopped (onStop: the set is not done).
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Text, Vibration, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { pauseTimer, resumeTimer, startTimer, timerView } from '@pr/core';
import { Button } from './Button';
import { ProgressBar } from './ProgressBar';
import { color, font, space, type } from '../theme';

const TICK_MS = 100;
const BUZZ_MS = 700;

export function SetTimer({ name, set, seconds, onDone, onStop }: { name: string; set: string; seconds: number; onDone: () => void; onStop: () => void }) {
  const [timer, setTimer] = useState(() => startTimer(seconds, Date.now()));
  const [now, setNow] = useState(timer.startedAt);
  const paused = timer.pausedAt !== null;
  const view = timerView(timer, now);
  const over = view.phase === 'done';
  const ended = useRef(false); // Stop and the last second can come together: only the first counts

  // The interval only redraws; the time itself comes from the phone's clock.
  useEffect(() => {
    if (paused || over) return;
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, [paused, over]);

  useEffect(() => {
    if (!over || ended.current) return;
    ended.current = true;
    Vibration.vibrate(BUZZ_MS);
    AccessibilityInfo.announceForAccessibility(`${set} done`);
    onDone();
  }, [over]); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = () => {
    if (ended.current) return;
    ended.current = true;
    onStop();
  };
  const toggle = () => {
    const at = Date.now();
    setTimer((t) => (paused ? resumeTimer(t, at) : pauseTimer(t, at)));
    setNow(at);
  };

  const lead = view.phase === 'lead';
  const left = view.phase === 'run' ? view.left : 0;
  return (
    <Modal visible animationType="fade" onRequestClose={stop} statusBarTranslucent navigationBarTranslucent>
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: color.bg, paddingHorizontal: space.lg, paddingVertical: space.xxl, justifyContent: 'space-between' }}>
        <View style={{ alignItems: 'center', gap: space.xs, paddingTop: space.lg }}>
          <Text style={[type.h3, { textAlign: 'center' }]} accessibilityRole="header">{name}</Text>
          <Text style={type.body}>{set} · {seconds} sec</Text>
        </View>
        <View style={{ alignItems: 'center', gap: space.sm }}>
          {/* Read out for the countdown only: every second of a long hold would never stop talking. */}
          <Text accessibilityLiveRegion={lead ? 'assertive' : 'none'} accessibilityLabel={lead ? view.text : `${left} seconds left`} numberOfLines={1} adjustsFontSizeToFit
            style={{ fontFamily: font.bodyBold, fontSize: 140, lineHeight: 160, color: color.accent, fontVariant: ['tabular-nums'], textAlign: 'center' }}>
            {lead ? view.text : left}
          </Text>
          <Text style={[type.body, { fontFamily: font.bodyBold }]}>{paused ? 'Paused' : lead ? 'Get ready' : 'sec left'}</Text>
          <View style={{ alignSelf: 'stretch' }}><ProgressBar value={lead ? 0 : seconds - left} max={seconds} label="Time done" /></View>
        </View>
        <View style={{ gap: space.md }}>
          <Button label={paused ? 'Resume' : 'Pause'} onPress={toggle} icon={<Ionicons name={paused ? 'play' : 'pause'} size={18} color={color.onAccent} />} />
          <Button variant="secondary" label="Stop" onPress={stop} icon={<Ionicons name="stop" size={18} color={color.text} />} />
          <Text style={[type.small, { textAlign: 'center' }]}>If you stop, this set is not marked done.</Text>
        </View>
      </View>
    </Modal>
  );
}
