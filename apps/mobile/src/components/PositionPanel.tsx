// "Get in position" (matches): shown after Start, BEFORE the match clock and the BOT start. The clock starts only after
// side-on is seen for ~1 s and a 3-2-1. "I'm ready" never skips that; after 20 s a small "Start anyway" shows.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { color, font, glass, radius, space, touch, type } from '../theme';
import { SideOnDrawing } from './SideOnDrawing';

/** Done on the floor: every push-up except against a wall, and the plank. */
const onFloor = (id: string) => id === 'plank' || (id.endsWith('pushup') && id !== 'wall_pushup');

export function PositionPanel({ exerciseId, exerciseName, sideOn, legs, countLeft, onAnyway }: {
  exerciseId: string; exerciseName: string;
  /** null = the camera can't tell (or sees nobody). */
  sideOn: boolean | null; legs: boolean | null;
  /** The 3-2-1, or null while waiting for side-on. */
  countLeft: number | null;
  /** null = not offered yet. */
  onAnyway: (() => void) | null;
}) {
  const [tapped, setTapped] = useState(false);
  const floor = onFloor(exerciseId);
  const box = { position: 'absolute' as const, left: space.md, right: space.md, bottom: space.md, backgroundColor: color.scrim,
    borderColor: glass.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: space.md };
  if (countLeft !== null) {
    return (
      <View style={[box, { alignItems: 'center' }]} accessible accessibilityLiveRegion="assertive" accessibilityLabel={`Starting in ${countLeft}`}>
        <Text style={type.label}>Starting · stay side-on</Text>
        <Text style={[type.number, { fontSize: 96, color: color.accent }]}>{countLeft || 'Go'}</Text>
      </View>
    );
  }
  const status = sideOn ? 'Side-on. Hold still…'
    : sideOn === false ? 'You are facing the phone. Turn so your side faces it.'
    : "Can't see both shoulders and hips yet.";
  return (
    <View style={box}>
      <Text style={type.label}>Get in position · {exerciseName}</Text>
      <SideOnDrawing standing={!floor} />
      <Text style={[type.body, { fontFamily: font.bodyBold, color: color.text, textAlign: 'center' }]}>
        {floor ? 'Lie' : 'Stand'} sideways to the phone, head to feet visible
      </Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Chip label="Side-on" ok={sideOn} />
        <Chip label="Legs in view" ok={legs} />
      </View>
      <Text style={[type.small, { color: color.text }]} accessibilityLiveRegion="polite">
        {status} The clock has not started: 3-2-1 begins when you are side-on.
      </Text>
      {/* The tap is acknowledged, but only side-on starts the countdown. */}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: tapped }} disabled={tapped} onPress={() => setTapped(true)}
        accessibilityLabel={tapped ? 'Waiting for side-on' : "I'm ready"} accessibilityHint="The countdown starts once you are side-on"
        style={({ pressed }) => ({ minHeight: touch + 8, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
          backgroundColor: tapped ? color.track : color.accentFill, opacity: pressed ? 0.85 : 1 })}>
        <Text style={{ fontFamily: font.bodyBold, fontSize: 18, color: tapped ? color.muted : color.onAccent }}>
          {tapped ? 'Waiting for side-on…' : "I'm ready"}
        </Text>
      </Pressable>
      {onAnyway && (
        <Pressable accessibilityRole="button" accessibilityLabel="Start anyway" accessibilityHint="Reps are not counted until you are side-on"
          onPress={onAnyway} style={{ minHeight: touch, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md }}>
          <Text style={[type.small, { color: color.blue }]}>Start anyway (reps count only side-on)</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Green = OK, red = not yet, grey = the camera can't tell. Icon + word, so it never relies on colour alone. */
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
