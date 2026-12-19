import { View, type ViewProps } from 'react-native';
import { color, radius, shadow, space } from '../theme';

/** Card outline, only where it means something: the opponent (blue), the winner (accent), battle (orange), an error (red). */
export type CardTone = 'blue' | 'accent' | 'battle' | 'red';
// Read at render time: the colours change with the theme.
const toneColor = (t: CardTone) => ({ blue: color.blueLine, accent: color.accent, battle: color.battle, red: color.redLine })[t];

/** Solid card: one flat surface, no blur. Light theme adds a soft shadow (white on near-white needs it). Name kept so screens stay as they are. */
export function GlassCard({ style, tone, ...rest }: ViewProps & { tone?: CardTone }) {
  return (
    <View
      style={[
        { backgroundColor: color.surface, borderRadius: radius.lg, padding: space.lg },
        shadow.cardSoft !== 'none' ? { boxShadow: shadow.cardSoft } : null,
        tone ? { borderWidth: 1.5, borderColor: toneColor(tone) } : null,
        style,
      ]}
      {...rest}
    />
  );
}
