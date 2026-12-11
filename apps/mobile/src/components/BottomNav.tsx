import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, font, glass, radius, touch } from '../theme';

type Icon = keyof typeof Ionicons.glyphMap;

// href null = screen not built yet (later phase). Shown disabled, not hidden, so the nav keeps its shape.
const ITEMS: { label: string; icon: Icon; href: '/home' | '/train' | '/battle' | '/food' | null }[] = [
  { label: 'Home', icon: 'home-outline', href: '/home' },
  { label: 'Train', icon: 'swap-horizontal-outline', href: '/train' },
  { label: 'Battle', icon: 'flash-outline', href: '/battle' },
  { label: 'Food', icon: 'restaurant-outline', href: '/food' },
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
        backgroundColor: color.bg,
        borderTopWidth: glass.borderWidth,
        borderTopColor: glass.border,
      }}
    >
      {ITEMS.map(({ label, icon, href }) => {
        const active = href === path;
        const tint = active ? color.accent : href ? color.muted : 'rgba(165,176,208,0.4)';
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
              backgroundColor: active ? 'rgba(255,196,0,0.12)' : 'transparent',
            }}
          >
            <Ionicons name={icon} size={20} color={tint} />
            <Text style={{ fontFamily: font.bodyBold, fontSize: 10, marginTop: 2, color: tint }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
