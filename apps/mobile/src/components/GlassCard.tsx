import { View, type ViewProps } from 'react-native';
import { color, radius, space, surface } from '../theme';

/** Card outline, only where it means something: the opponent (blue), the winner (accent), battle (orange), an error (red). */
export type CardTone = 'blue' | 'accent' | 'battle' | 'red';
const TONE: Record<CardTone, string> = { blue: color.blueLine, accent: color.accent, battle: color.battle, red: color.redLine };

/** Solid card: one flat surface, no border, no blur (the new look has fewer glass layers). Name kept so screens stay as they are. */
export function GlassCard({ style, tone, ...rest }: ViewProps & { tone?: CardTone }) {
  return (
    <View
      style={[
        { backgroundColor: surface, borderRadius: radius.lg, padding: space.lg },
        tone ? { borderWidth: 1.5, borderColor: TONE[tone] } : null,
        style,
      ]}
      {...rest}
    />
  );
}
