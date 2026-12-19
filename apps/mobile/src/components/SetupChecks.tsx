// The small pre-start checklist card: only failed checks, at most 3 short lines, so it does not cover the camera.
// Screen readers get the full advice for each line.
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { setupCard, type referee } from '@pr/core';
import { color, font, space, type } from '../theme';

export function SetupChecks({ checks, advice }: { checks: referee.SetupCheck[] | null; advice: boolean }) {
  const card = setupCard(checks);
  if (card.state === 'waiting') return <Text style={type.small}>Starting the camera…</Text>;
  if (card.state === 'ok') {
    return (
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }} accessible accessibilityLiveRegion="polite"
        accessibilityLabel="All camera checks OK">
        <Ionicons name="checkmark-circle" size={18} color={color.mint} />
        <Text style={[type.body, { fontFamily: font.bodyBold }]}>All set</Text>
      </View>
    );
  }
  const tone = advice ? color.accent : color.red;
  return (
    <View style={{ gap: 2 }} accessibilityRole="list">
      {card.lines.map((l, i) => (
        <View key={l.id} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }} accessible accessibilityLabel={l.full}>
          <Ionicons name={advice ? 'alert-circle' : 'close-circle'} size={16} color={tone} />
          <Text style={[type.small, { flex: 1, color: color.text }]} numberOfLines={1}>{l.text}</Text>
          {/* Extra failed checks: counted on the last line, never a 4th line. */}
          {i === card.lines.length - 1 && card.more > 0 && <Text style={type.small}>+{card.more} more</Text>}
        </View>
      ))}
    </View>
  );
}
