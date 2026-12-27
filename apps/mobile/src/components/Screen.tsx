import type { ReactNode, Ref } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { color, space } from '../theme';
import { BottomNav } from './BottomNav';

/** Safe-area page with scrolling content, optional bottom nav and an optional `footer` (a main button) pinned above it. */
export function Screen({ children, nav = true, footer, scrollRef }: { children: ReactNode; nav?: boolean; footer?: ReactNode; scrollRef?: Ref<ScrollViewInstance> }) {
  return (
    <SafeAreaView edges={nav ? ['top'] : ['top', 'bottom']} style={{ flex: 1, backgroundColor: color.bg }}>
      {/* handled: with the keyboard open, the first tap on a button works instead of only closing the keyboard. */}
      <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, gap: space.lg, flexGrow: 1 }}>{children}</ScrollView>
      {footer && <View style={{ paddingHorizontal: space.xl, paddingVertical: space.md }}>{footer}</View>}
      {nav && <BottomNav />}
    </SafeAreaView>
  );
}
