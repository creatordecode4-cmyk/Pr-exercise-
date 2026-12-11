import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { progress } from '@pr/core';
import { color } from '../theme';

type Props = { value: number; max: number; label: string; tone?: 'accent' | 'mint' | 'blue' };

export function ProgressBar({ value, max, label, tone = 'accent' }: Props) {
  const pct = `${progress(value, max) * 100}%` as const;
  const colors = tone === 'accent' ? color.accentGradient : tone === 'blue' ? ([color.blue, color.blue] as const) : ([color.blue, color.mint] as const);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max, now: value }}
      style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}
    >
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: pct, height: '100%' }} />
    </View>
  );
}
