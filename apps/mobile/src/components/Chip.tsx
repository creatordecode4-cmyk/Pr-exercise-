import type { ReactNode } from 'react';
import { Pressable, Text, type StyleProp, type ViewStyle } from 'react-native';
import { color, font, glass, radius } from '../theme';

type Props = {
  label: string;
  selected?: boolean;
  icon?: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  /** Read out instead of the label, e.g. "Advanced, locked". */
  a11yLabel?: string;
};

const HEIGHT = 32;

/** Pill label. Pressable chips get hitSlop so the touch target reaches 44px. */
export function Chip({ label, selected, icon, onPress, style, a11yLabel }: Props) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={a11yLabel}
      accessibilityState={onPress ? { selected: !!selected } : undefined}
      hitSlop={onPress ? (44 - HEIGHT) / 2 : undefined}
      style={[
        {
          height: HEIGHT,
          paddingHorizontal: 14,
          borderRadius: radius.pill,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          backgroundColor: selected ? color.accentFill : glass.fill,
          borderWidth: glass.borderWidth,
          borderColor: selected ? color.accentFill : glass.border,
        },
        style,
      ]}
    >
      {icon}
      <Text style={{ fontFamily: font.bodyBold, fontSize: 12, color: selected ? color.onAccent : color.text }}>{label}</Text>
    </Pressable>
  );
}
