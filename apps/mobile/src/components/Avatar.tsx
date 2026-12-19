import { Text, View } from 'react-native';
import { color, font, surfaceRaised } from '../theme';

type Props = { name: string; size?: number; ring?: 'accent' | 'blue' };

/** Initial in a ringed circle. Swap for a photo once profiles exist. */
export function Avatar({ name, size = 40, ring = 'accent' }: Props) {
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={name}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: ring === 'accent' ? color.accent : color.blue,
        backgroundColor: surfaceRaised,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontFamily: font.heading, fontSize: size * 0.42, color: color.text }}>
        {name.charAt(0).toUpperCase()}
      </Text>
    </View>
  );
}
