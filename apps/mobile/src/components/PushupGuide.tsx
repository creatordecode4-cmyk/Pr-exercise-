// First push-up set on this phone: one "how to film it" card, shown once and remembered on the phone (AsyncStorage).
// The drawing is made from plain Views and an icon: phone on the floor, you side-on, about 2 m away.
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Button } from './Button';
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
      <Drawing />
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

/** Phone on the floor (left) -- about 2 m -- a side-on push-up (right), on one floor line. */
function Drawing() {
  const ink = color.text;
  return (
    <View accessible accessibilityRole="image"
      accessibilityLabel="Drawing: the phone stands on the floor, you are side-on to it, about 2 metres away, in a push-up"
      style={{ height: 92, justifyContent: 'flex-end' }}>
      {/* phone, standing on the floor */}
      <View style={{ position: 'absolute', left: 4, bottom: 4 }}>
        <Ionicons name="phone-portrait-outline" size={34} color={color.accent} />
      </View>
      {/* distance */}
      <View style={{ position: 'absolute', left: 44, right: 150, bottom: 26, alignItems: 'center' }}>
        <Text style={[type.small, { fontFamily: font.bodyBold, color: color.text }]}>about 2 m</Text>
        <View style={{ alignSelf: 'stretch', borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: color.muted, marginTop: 2 }} />
      </View>
      {/* side-on push-up: head, straight body (shoulders to ankles), straight arms */}
      <View style={{ position: 'absolute', right: 8, bottom: 4, width: 140, height: 50 }}>
        <View style={{ position: 'absolute', left: 6, top: 2, width: 16, height: 16, borderRadius: 8, borderWidth: 2.5, borderColor: ink }} />
        <View style={{ position: 'absolute', left: 18, top: 24, width: 120, height: 3, backgroundColor: ink, transform: [{ rotate: '8deg' }] }} />
        <View style={{ position: 'absolute', left: 26, top: 24, width: 3, height: 26, backgroundColor: ink }} />
      </View>
      {/* floor */}
      <View style={{ height: 2, backgroundColor: color.line, borderRadius: 1 }} />
    </View>
  );
}
