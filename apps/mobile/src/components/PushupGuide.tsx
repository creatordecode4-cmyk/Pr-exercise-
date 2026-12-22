// First push-up set on this phone: one "how to film it" card, shown once and remembered on the phone (AsyncStorage).
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Button } from './Button';
import { SideOnDrawing } from './SideOnDrawing';
import { color, font, glass, radius, space, type } from '../theme';

const KEY = 'pr.pushupGuideSeen.v1';
const isPushup = (id: string) => id.endsWith('pushup') && id !== 'knee_pushup';

/** open = show the card now. Not shown for other exercises; storage errors never block the set (shown once more). */
export function usePushupGuide(exerciseId: string) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!isPushup(exerciseId)) return;
    let live = true;
    AsyncStorage.getItem(KEY).then((v) => { if (live && v === null) setOpen(true); }, () => undefined);
    return () => { live = false; };
  }, [exerciseId]);
  const done = () => { setOpen(false); AsyncStorage.setItem(KEY, '1').catch(() => undefined); };
  return { open, done };
}

export const PUSHUP_GUIDE_POINTS = [
  'Straight legs: knee push-ups don\'t count',
  'Straight body: one line from shoulders to ankles',
  'Chest down until your elbows are about 90°',
] as const;

export function PushupGuide({ onDone }: { onDone: () => void }) {
  return (
    <View style={{ position: 'absolute', left: space.md, right: space.md, bottom: space.md, backgroundColor: color.scrim,
      borderColor: glass.border, borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: space.md }}>
      <Text style={type.label} accessibilityRole="header">How to film your push-ups</Text>
      <SideOnDrawing standing={false} />
      <View style={{ gap: space.xs }} accessibilityRole="list">
        {PUSHUP_GUIDE_POINTS.map((p) => (
          <View key={p} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <Ionicons name="checkmark-circle" size={16} color={color.mint} />
            <Text style={[type.small, { flex: 1, color: color.text }]}>{p}</Text>
          </View>
        ))}
      </View>
      <Button label="Got it" onPress={onDone} />
    </View>
  );
}
