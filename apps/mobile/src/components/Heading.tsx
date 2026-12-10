import { Text, type TextStyle } from 'react-native';
import { color, font, type } from '../theme';

type Props = { text: string; highlight?: string; size?: 'h1' | 'h2'; style?: TextStyle };

/** Condensed heading with ONE word set in Instrument Serif Italic. */
export function Heading({ text, highlight, size = 'h2', style }: Props) {
  const at = highlight ? text.indexOf(highlight) : -1;
  const base = [type[size], style];
  if (at < 0 || !highlight) return <Text accessibilityRole="header" style={base}>{text}</Text>;
  return (
    <Text accessibilityRole="header" style={base}>
      {text.slice(0, at)}
      <Text style={{ fontFamily: font.highlight, fontWeight: 'normal', color: style?.color ?? color.text }}>{highlight}</Text>
      {text.slice(at + highlight.length)}
    </Text>
  );
}
