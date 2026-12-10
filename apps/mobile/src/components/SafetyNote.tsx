// Shown on every setup panel: warm-up (first set of the day only) and stop-if-pain.
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { STOP_IF_PAIN, WARM_UP_TEXT } from '@pr/core';
import { useWarmUpDue } from '../lib/safety';
import { color, space, type } from '../theme';

export function SafetyNote() {
  const warmUp = useWarmUpDue();
  return (
    <View style={{ gap: space.xs }}>
      {warmUp && (
        <View style={{ flexDirection: 'row', gap: space.sm }} accessible accessibilityLabel={WARM_UP_TEXT}>
          <Ionicons name="flame-outline" size={16} color={color.accent} />
          <Text style={[type.small, { flex: 1, color: color.text }]}>{WARM_UP_TEXT}</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: space.sm }} accessible accessibilityLabel={STOP_IF_PAIN}>
        <Ionicons name="hand-left-outline" size={16} color={color.red} />
        <Text style={[type.small, { flex: 1 }]}>{STOP_IF_PAIN}</Text>
      </View>
    </View>
  );
}
