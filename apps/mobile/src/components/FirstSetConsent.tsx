// Before the camera ever opens: what the camera does with video, and the safety basics. Shown once.
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { CAMERA_CONSENT, FITNESS_DISCLAIMER, STOP_IF_PAIN, WARM_UP_TEXT } from '@pr/core';
import { Screen } from './Screen';
import { Heading } from './Heading';
import { GlassCard } from './GlassCard';
import { Button } from './Button';
import { TextLink } from './TextLink';
import { color, space, type } from '../theme';

const ROWS = [
  { icon: 'videocam-outline', title: 'Video stays on your phone', text: CAMERA_CONSENT },
  { icon: 'flame-outline', title: 'Warm up', text: WARM_UP_TEXT },
  { icon: 'hand-left-outline', title: 'Stop if it hurts', text: STOP_IF_PAIN },
  { icon: 'medkit-outline', title: 'Not medical advice', text: FITNESS_DISCLAIMER },
] as const;

export function FirstSetConsent({ onAccept }: { onAccept: () => void }) {
  return (
    <Screen nav={false}>
      <Heading size="h1" text="Before your first set" highlight="first set" />
      {ROWS.map((r) => (
        <GlassCard key={r.title} style={{ flexDirection: 'row', gap: space.md }}>
          <Ionicons name={r.icon} size={22} color={color.accent} />
          <View style={{ flex: 1, gap: space.xs }}>
            <Text style={type.h3}>{r.title}</Text>
            <Text style={type.body}>{r.text}</Text>
          </View>
        </GlassCard>
      ))}
      <TextLink label="Read the privacy policy" onPress={() => router.push('/privacy')} style={{ color: color.blue }} />
      <Button label="I understand, open the camera" onPress={onAccept} />
      <Button label="Not now" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
