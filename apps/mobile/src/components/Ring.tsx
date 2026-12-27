import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { progress } from '@pr/core';
import { color } from '../theme';

const SIZE = 104;
const STROKE = 10;

/** Progress ring with its number in the middle. `warnOver`: turns red past `max`. */
export function Ring({ value, max, label, warnOver, children }: { value: number; max: number; label: string; warnOver?: boolean; children: ReactNode }) {
  const r = (SIZE - STROKE) / 2;
  const c = 2 * Math.PI * r;
  const p = progress(value, max);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
      style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={r} stroke={color.track} strokeWidth={STROKE} fill="none" />
        {/* Nothing done: no arc (a round cap would draw a dot that looks like progress). */}
        {p > 0 && (
          <Circle
            cx={SIZE / 2} cy={SIZE / 2} r={r} stroke={warnOver && value > max && max > 0 ? color.red : color.accent} strokeWidth={STROKE} fill="none"
            strokeLinecap="round" strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - p)}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
        )}
      </Svg>
      {children}
    </View>
  );
}
