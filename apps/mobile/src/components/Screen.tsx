import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { color, space } from '../theme';
import { BottomNav } from './BottomNav';

/** Safe-area page with scrolling content and optional bottom nav. */
export function Screen({ children, nav = true }: { children: ReactNode; nav?: boolean }) {
  return (
    <SafeAreaView edges={nav ? ['top'] : ['top', 'bottom']} style={{ flex: 1, backgroundColor: color.bg }}>
      {/* handled: with the keyboard open, the first tap on a button works instead of only closing the keyboard. */}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, gap: space.lg, flexGrow: 1 }}>{children}</ScrollView>
      {nav && <BottomNav />}
    </SafeAreaView>
  );
}
