import { Platform, View, type ViewProps } from 'react-native';
import { glass, radius, space } from '../theme';

// Shortcut: real backdrop blur only on web. On native the cards sit on a flat background, so blur
// would be invisible. Revisit with expo-blur when a card overlays imagery or scrolling content.
const webBlur = Platform.OS === 'web' ? ({ backdropFilter: `blur(${glass.blur}px)` } as object) : null;

export function GlassCard({ style, ...rest }: ViewProps) {
  return (
    <View
      style={[
        {
          backgroundColor: glass.fill,
          borderColor: glass.border,
          borderWidth: glass.borderWidth,
          borderRadius: radius.lg,
          padding: space.lg,
        },
        webBlur,
        style,
      ]}
      {...rest}
    />
  );
}
