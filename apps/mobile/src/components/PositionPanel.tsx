// "Get in position" (matches): shown after Start, BEFORE the match clock and the BOT start. The clock starts only after
// side-on is seen for ~1 s and a 3-2-1. "I'm ready" never skips that; after 20 s a small "Start anyway" shows.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { referee } from '@pr/core';
import { color, font, glass, radius, space, type } from '../theme';
import { CARD_MAX, CameraCard, CardButton, type CardFold } from './CameraCard';

export function PositionPanel({ prompt, fold, front = false, sideOn, legs, countLeft, onAnyway }: {
  /** Filmed from the front (push-ups vs a BOT): `sideOn` then means in push-up position, facing the phone. */
  front?: boolean;
  prompt: referee.CameraPrompt | null;
  fold: CardFold;
  /** null = the camera can't tell (or sees nobody). */
  sideOn: boolean | null;
  /** The setup check 'body': legs in view, or the arms when filmed from the front. */
  legs: boolean | null;
  /** The 3-2-1, or null while waiting for side-on. */
  countLeft: number | null;
  /** null = not offered yet. */
  onAnyway: (() => void) | null;
}) {
  const [tapped, setTapped] = useState(false);
  const what = front ? 'in position' : 'side-on';
  if (countLeft !== null) {
    return (
      <View testID="camera-card" accessible accessibilityLiveRegion="assertive" accessibilityLabel={`Starting in ${countLeft}`}
        style={{ position: 'absolute', left: space.md, right: space.md, bottom: space.md, maxHeight: CARD_MAX, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
          backgroundColor: color.scrim, borderColor: glass.border, borderWidth: 1, borderRadius: radius.lg, padding: space.sm }}>
        <Text style={type.label} maxFontSizeMultiplier={1.3}>Starting · stay {what}</Text>
        <Text maxFontSizeMultiplier={1} style={[type.number, { fontSize: 96, lineHeight: 104, color: color.accent }]}>{countLeft || 'Go'}</Text>
      </View>
    );
  }
  return (
    <CameraCard prompt={prompt} fold={fold} footerWhenFolded={!!onAnyway}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {/* The tap is acknowledged, but only side-on starts the countdown. */}
          <CardButton label={tapped ? (front ? 'Waiting for you…' : 'Waiting for side-on…') : "I'm ready"} a11yLabel={tapped ? `Waiting for you to be ${what}` : "I'm ready"}
            hint={`The countdown starts once you are ${what}`} onPress={tapped ? undefined : () => setTapped(true)} />
          {onAnyway && <CardButton quiet label="Start anyway" hint={front ? 'Reps are not counted until I see your shoulders, elbows and hands' : 'Reps are not counted until you are side-on'} onPress={onAnyway} />}
        </View>
      }>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Chip label={front ? 'In position' : 'Side-on'} ok={sideOn} />
        <Chip label={front ? 'Arms in view' : 'Legs in view'} ok={legs} />
      </View>
      <Text style={type.small}>{front
        ? onAnyway ? 'If you start anyway, reps count only when I see your shoulders, elbows and hands.' : '3-2-1 starts when I see your shoulders, elbows and hands, arms straight. Legs are not needed.'
        : onAnyway ? 'If you start anyway, reps count only side-on.' : 'Get in position. 3-2-1 starts when you are side-on.'}</Text>
    </CameraCard>
  );
}

/** Green = OK, red = not yet, grey = the camera can't tell. Icon + word, so it never relies on colour alone. */
function Chip({ label, ok }: { label: string; ok: boolean | null }) {
  const tone = ok === null ? color.muted : ok ? color.mint : color.red;
  const state = ok === null ? 'waiting' : ok ? 'OK' : 'not yet';
  return (
    <View accessible accessibilityLabel={`${label}: ${state}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs,
      minHeight: 32, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1.5, borderColor: tone }}>
      <Ionicons name={ok === null ? 'ellipse-outline' : ok ? 'checkmark-circle' : 'close-circle'} size={16} color={tone} />
      <Text style={[type.small, { fontFamily: font.bodyBold, color: color.text }]}>{label}</Text>
    </View>
  );
}
