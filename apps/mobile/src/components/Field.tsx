import { Text, TextInput, View, type TextInputProps } from 'react-native';
import { color, font, glass, radius, space, touch, type } from '../theme';

type Props = TextInputProps & { label: string; error?: string };

/** Labelled text input with an error line. */
export function Field({ label, error, style, ...input }: Props) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={type.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={color.muted}
        style={[
          {
            minHeight: touch + 4,
            borderRadius: radius.md,
            borderWidth: glass.borderWidth,
            borderColor: error ? color.red : glass.border,
            backgroundColor: glass.fill,
            paddingHorizontal: space.lg,
            color: color.text,
            fontFamily: font.body,
            fontSize: 16, // 16+ stops iOS Safari zooming in on focus
          },
          style,
        ]}
        {...input}
      />
      {error ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red }]}>{error}</Text> : null}
    </View>
  );
}
