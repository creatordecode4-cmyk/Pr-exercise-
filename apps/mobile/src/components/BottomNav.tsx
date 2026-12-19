import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, font, radius, surfaceRaised, TAB_HEADER, touch } from '../theme';

type Icon = keyof typeof Ionicons.glyphMap;

// href null = screen not built yet (later phase). Shown disabled, not hidden, so the nav keeps its shape.
const ITEMS: { label: string; icon: Icon; href: '/home' | '/train' | '/battle' | '/food' | null }[] = [
  // Same icon as each screen's header (TAB_HEADER), outline style in the bar.
  { label: 'Home', icon: `${TAB_HEADER.home.icon}-outline`, href: '/home' },
  { label: 'Train', icon: `${TAB_HEADER.train.icon}-outline`, href: '/train' },
  { label: 'Battle', icon: `${TAB_HEADER.battle.icon}-outline`, href: '/battle' },
  { label: 'Food', icon: `${TAB_HEADER.food.icon}-outline`, href: '/food' },
  { label: 'Ranks', icon: 'trophy-outline', href: null },
];

export function BottomNav() {
  const path = usePathname();
  const { bottom } = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        paddingTop: 6,
        paddingBottom: Math.max(bottom, 8),
        paddingHorizontal: 8,
        backgroundColor: surfaceRaised,
      }}
    >
      {ITEMS.map(({ label, icon, href }) => {
        const active = href === path;
        const tint = active ? color.accent : href ? color.muted : color.disabled;
        return (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityLabel={href ? label : `${label}, coming soon`}
            accessibilityState={{ selected: active, disabled: !href }}
            disabled={!href || active}
            onPress={() => href && router.replace(href)}
            style={{
              flex: 1,
              minHeight: touch + 8,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.md,
              backgroundColor: active ? color.accentSoft : 'transparent',
            }}
          >
            <Ionicons name={icon} size={22} color={tint} />
            <Text style={{ fontFamily: font.bodyBold, fontSize: 11, marginTop: 2, color: tint }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
