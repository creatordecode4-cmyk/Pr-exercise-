import { Text, View, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { color, font, radius, TAB_HEADER, type, type TabKey } from '../theme';

type Props = { text: string; highlight?: string; size?: 'h1' | 'h2'; style?: TextStyle; /** Main tab: shows that tab's own icon chip. */ tab?: TabKey;
  /** Stay on one line; text that doesn't fit ends in "…" (for names). */ oneLine?: boolean };

/** Condensed heading with ONE word set in Instrument Serif Italic. */
export function Heading({ text, highlight, size = 'h2', style, tab, oneLine }: Props) {
  const at = highlight ? text.indexOf(highlight) : -1;
  const base = [type[size], style, tab ? { flexShrink: 1 } : null];
  const lines = oneLine ? 1 : undefined;
  const title = at < 0 || !highlight
    ? <Text accessibilityRole="header" numberOfLines={lines} style={base}>{text}</Text>
    : (
      <Text accessibilityRole="header" numberOfLines={lines} style={base}>
        {text.slice(0, at)}
        <Text style={{ fontFamily: font.highlight, fontWeight: 'normal', color: style?.color ?? color.text }}>{highlight}</Text>
        {text.slice(at + highlight.length)}
      </Text>
    );
  if (!tab) return title;
  const h = TAB_HEADER[tab];
  const tint = h.tone === 'battle' ? color.battle : color.accent;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ width: 44, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: h.tone === 'battle' ? color.battleSoft : color.accentSoft }}>
        <Ionicons name={h.icon} size={24} color={tint} />
      </View>
      {title}
    </View>
  );
}
