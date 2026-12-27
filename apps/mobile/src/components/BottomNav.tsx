import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressScale } from './PressScale';
import { color, font, radius, shadow, TAB_HEADER, touch } from '../theme';

type Icon = keyof typeof Ionicons.glyphMap;

// Only screens that exist. Battle is the round lime button in the middle.
const ITEMS: { label: string; icon: Icon; href: '/home' | '/train' | '/battle' | '/food' | '/settings' }[] = [
  { label: 'Home', icon: TAB_HEADER.home.icon, href: '/home' },
  { label: 'Workout', icon: TAB_HEADER.train.icon, href: '/train' },
  { label: 'Battle', icon: TAB_HEADER.battle.icon, href: '/battle' },
  { label: 'Food', icon: TAB_HEADER.food.icon, href: '/food' },
  { label: 'Profile', icon: 'person', href: '/settings' },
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
        backgroundColor: color.surfaceRaised,
        borderTopWidth: 1,
        borderTopColor: color.cardBorder,
      }}
    >
      {ITEMS.map(({ label, icon, href }) => {
        const active = href === path;
        const round = href === '/battle';
        return (
          <PressScale
            key={href}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
            disabled={active}
            onPress={() => router.replace(href)}
            style={{ flex: 1 }}
            inner={{ minHeight: touch + 8, alignItems: 'center', justifyContent: 'center', gap: 2 }}
          >
            {round ? (
              <View style={{ width: 36, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: color.accentFill, boxShadow: shadow.glow }}>
                <Ionicons name={icon} size={20} color={color.onAccent} />
              </View>
            ) : (
              <View style={{ height: 36, justifyContent: 'center' }}>
                <Ionicons name={active ? icon : (`${icon}-outline` as Icon)} size={24} color={active ? color.accent : color.muted} />
              </View>
            )}
            <Text style={{ fontFamily: font.bodyBold, fontSize: 11, color: active ? color.accent : color.muted }}>{label}</Text>
          </PressScale>
        );
      })}
    </View>
  );
}
