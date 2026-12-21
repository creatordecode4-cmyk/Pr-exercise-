// "Get in position" (matches): shown after Start, BEFORE the match clock and the BOT start. Two live chips from the
// existing camera checks and a big "I'm ready". The clock starts when both chips are green for ~1 s, on the tap, or after 15 s.
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { referee } from '@pr/core';
import { color, font, glass, radius, space, touch, type } from '../theme';

export function PositionPanel({ chips, secondsLeft, onReady, exerciseName }: {
  chips: referee.PositionChips; secondsLeft: number; onReady: () => void; exerciseName: string;
}) {
  return (
    <View style={{ position: 'absolute', left: space.md, right: space.md, bottom: space.md, backgroundColor: color.scrim,
      borderColor: glass.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: space.md }}>
      <View style={{ gap: 2 }}>
        <Text style={type.label}>Get in position · {exerciseName}</Text>
        <Text style={[type.small, { color: color.text }]} accessibilityLiveRegion="polite">
          The clock has not started. It starts when both are green, when you tap "I'm ready", or in {secondsLeft} s.
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Chip label="Side-on" ok={chips.sideOn} />
        <Chip label="Legs in view" ok={chips.legsInView} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="I'm ready, start the clock" onPress={onReady}
        style={({ pressed }) => ({ minHeight: touch + 16, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
          backgroundColor: color.accentFill, opacity: pressed ? 0.85 : 1 })}>
        <Text style={{ fontFamily: font.bodyBold, fontSize: 18, color: color.onAccent }}>I'm ready</Text>
      </Pressable>
    </View>
  );
}

/** Green = OK, red = not yet, grey = no camera reading yet. Icon + word, so it never relies on colour alone. */
function Chip({ label, ok }: { label: string; ok: boolean | null }) {
  const tone = ok === null ? color.muted : ok ? color.mint : color.red;
  const state = ok === null ? 'waiting' : ok ? 'OK' : 'not yet';
  return (
    <View accessible accessibilityLabel={`${label}: ${state}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs,
      minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1.5, borderColor: tone }}>
      <Ionicons name={ok === null ? 'ellipse-outline' : ok ? 'checkmark-circle' : 'close-circle'} size={18} color={tone} />
      <Text style={[type.body, { fontFamily: font.bodyBold, color: color.text }]}>{label}</Text>
    </View>
  );
}
