import { View, type ViewProps } from 'react-native';
import { color, radius, shadow, space } from '../theme';

/** Card outline, only where it means something: the opponent (blue), the winner (accent), battle (orange), an error (red). */
export type CardTone = 'blue' | 'accent' | 'battle' | 'red';
// Read at render time: the colours change with the theme.
const toneColor = (t: CardTone) => ({ blue: color.blueLine, accent: color.accent, battle: color.battle, red: color.redLine })[t];

/** Card from the theme: Purple = translucent white glass, white outline, soft purple shadow; Dark = solid, no outline. */
export function GlassCard({ style, tone, ...rest }: ViewProps & { tone?: CardTone }) {
  return (
    <View
      style={[
        { backgroundColor: color.card, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: color.cardBorder },
        shadow.cardSoft !== 'none' ? { boxShadow: shadow.cardSoft } : null,
        tone ? { borderWidth: 1.5, borderColor: toneColor(tone) } : null,
        style,
      ]}
      {...rest}
    />
  );
}
