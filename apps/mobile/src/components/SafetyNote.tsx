// Shown on every setup panel: warm-up (first set of the day only) and stop-if-pain.
// `compact`: the first sentence of each, one line, for the small panel over the camera (screen readers get it all).
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { STOP_IF_PAIN, WARM_UP_TEXT } from '@pr/core';
import { useWarmUpDue } from '../lib/safety';
import { color, space, type } from '../theme';

const first = (t: string) => t.split(/(?<=\.) /)[0].replace(/ \(.*$/, '');

export function SafetyNote({ compact = false }: { compact?: boolean }) {
  const warmUp = useWarmUpDue();
  return (
    <View style={{ gap: compact ? 2 : space.xs }}>
      {warmUp && (
        <View style={{ flexDirection: 'row', gap: space.sm }} accessible accessibilityLabel={WARM_UP_TEXT}>
          <Ionicons name="flame-outline" size={16} color={color.accent} />
          <Text style={[type.small, { flex: 1, color: color.text }]} numberOfLines={compact ? 1 : undefined}>{compact ? first(WARM_UP_TEXT) : WARM_UP_TEXT}</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: space.sm }} accessible accessibilityLabel={STOP_IF_PAIN}>
        <Ionicons name="hand-left-outline" size={16} color={color.red} />
        <Text style={[type.small, { flex: 1 }]} numberOfLines={compact ? 1 : undefined}>{compact ? first(STOP_IF_PAIN) : STOP_IF_PAIN}</Text>
      </View>
    </View>
  );
}
