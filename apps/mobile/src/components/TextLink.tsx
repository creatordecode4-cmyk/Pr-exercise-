// Small text that navigates. Text alone is a tiny tap target, so it sits in a 44×44 minimum Pressable.
import { Pressable, Text, type TextStyle } from 'react-native';
import { space, touch, type } from '../theme';

export function TextLink({ label, onPress, style, a11yLabel }: { label: string; onPress: () => void; style?: TextStyle; a11yLabel?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" accessibilityLabel={a11yLabel ?? label}
      style={{ minHeight: touch, minWidth: touch, justifyContent: 'center', paddingHorizontal: space.xs }}>
      <Text style={[type.small, style]}>{label}</Text>
    </Pressable>
  );
}
