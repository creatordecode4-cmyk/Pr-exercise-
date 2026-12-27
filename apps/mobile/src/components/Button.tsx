import type { ReactNode } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { PressScale } from './PressScale';
import { color, font, glass, radius, shadow, touch } from '../theme';

type Props = {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary';
  /** The one main action of a screen: taller, bigger text. */
  big?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Screen-reader name when the visible label needs more context (e.g. which set a timer belongs to). */
  a11yLabel?: string;
};

export function Button({ label, onPress, variant = 'primary', big, icon, style, a11yLabel }: Props) {
  const primary = variant === 'primary';
  const inner = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      {icon}
      <Text style={{ fontFamily: font.bodyBold, fontSize: big ? 20 : 15, color: primary ? color.onAccent : color.text }}>
        {label}
      </Text>
    </View>
  );
  const box: ViewStyle = { minHeight: big ? touch * 1.5 : touch + 8, borderRadius: radius.pill, justifyContent: 'center', paddingHorizontal: 20 };

  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={a11yLabel ?? label}
      onPress={onPress}
      style={style}
      // Glow only on a main button that does something right now (not while it says "Saving…").
      inner={[{ borderRadius: radius.pill }, primary && onPress ? { boxShadow: shadow.glow } : null]}
    >
      {primary ? (
        <LinearGradient colors={color.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={box}>
          {inner}
        </LinearGradient>
      ) : (
        <View style={[box, { backgroundColor: glass.fill, borderColor: glass.border, borderWidth: glass.borderWidth }]}>
          {inner}
        </View>
      )}
    </PressScale>
  );
}
