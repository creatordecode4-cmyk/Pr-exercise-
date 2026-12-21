// "Why only N counted": a short breakdown on the result screens, from the referee's own rep reasons and the time
// counting was paused (facing the camera). Nothing is re-judged here.
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { referee } from '@pr/core';
import { GlassCard } from './GlassCard';
import { color, font, space, type } from '../theme';

const ICON: Record<referee.WhyKind, keyof typeof Ionicons.glyphMap> = {
  facing: 'walk-outline', knees: 'body-outline', shallow: 'arrow-down-outline', body: 'remove-outline',
  legs_unseen: 'eye-off-outline', too_fast: 'speedometer-outline', camera: 'videocam-off-outline', other: 'help-circle-outline',
};

export function WhyCard({ why }: { why: referee.Why | null | undefined }) {
  if (!why || !why.lines.length) return null;
  return (
    <GlassCard style={{ gap: space.sm }}>
      <Text style={type.h3} accessibilityRole="header">{why.title}</Text>
      {why.lines.map((l) => (
        <View key={`${l.kind}-${l.text}`} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
          <Ionicons name={ICON[l.kind]} size={18} color={color.accent} />
          <Text style={[type.body, { flex: 1 }]}>{l.text}</Text>
        </View>
      ))}
      <Text style={[type.small, { fontFamily: font.bodyBold }]}>Tip: {why.tip}</Text>
    </GlassCard>
  );
}
