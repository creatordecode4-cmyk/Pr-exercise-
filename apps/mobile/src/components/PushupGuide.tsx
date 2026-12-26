// First push-up set on this phone: one "how to film it" card, shown once and remembered on the phone (AsyncStorage).
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraCard, CardButton, type CardFold } from './CameraCard';
import { FrontDrawing, SideOnDrawing } from './SideOnDrawing';
import { color, space, type } from '../theme';

const KEY = 'pr.pushupGuideSeen.v1';
// Vs a BOT the phone goes somewhere else (in front of the head), so that card is shown once too.
const KEY_FRONT = 'pr.pushupFrontGuideSeen.v1';
const isPushup = (id: string) => id.endsWith('pushup') && id !== 'knee_pushup';

/** open = show the card now. Not shown for other exercises; storage errors never block the set (shown once more). */
export function usePushupGuide(exerciseId: string, front = false) {
  const key = front ? KEY_FRONT : KEY;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!isPushup(exerciseId)) return;
    let live = true;
    AsyncStorage.getItem(key).then((v) => { if (live && v === null) setOpen(true); }, () => undefined);
    return () => { live = false; };
  }, [exerciseId, key]);
  const done = () => { setOpen(false); AsyncStorage.setItem(key, '1').catch(() => undefined); };
  return { open, done };
}

export const PUSHUP_GUIDE_POINTS = [
  'Straight legs: knee push-ups don\'t count',
  'Straight body: one line from shoulders to ankles',
  'Chest down until your elbows are about 90°',
] as const;

export const FRONT_GUIDE_POINTS = [
  'Phone in front of your head, raised on a chair or a box',
  'Knees and feet in the picture, or reps don\'t count',
  'Straight legs, knees off the floor, chest down',
] as const;

export function PushupGuide({ onDone, fold, front }: { onDone: () => void; fold: CardFold; front?: boolean }) {
  return (
    <CameraCard prompt={null} title="How to film your push-ups" fold={fold} footerWhenFolded
      footer={<View style={{ flexDirection: 'row' }}><CardButton label="Got it" onPress={onDone} /></View>}>
      <View style={{ gap: space.xs }} accessibilityRole="list">
        {(front ? FRONT_GUIDE_POINTS : PUSHUP_GUIDE_POINTS).map((p) => (
          <View key={p} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <Ionicons name="checkmark-circle" size={16} color={color.mint} />
            <Text style={[type.small, { flex: 1, color: color.text }]}>{p}</Text>
          </View>
        ))}
      </View>
      {front ? <FrontDrawing /> : <SideOnDrawing standing={false} />}
    </CameraCard>
  );
}
