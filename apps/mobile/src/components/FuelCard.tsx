import { Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { ESTIMATE, progress, roundKcal, roundMacro, type Macros } from '@pr/core';
import { GlassCard } from './GlassCard';
import { ProgressBar } from './ProgressBar';
import { color, space, type } from '../theme';

const n = (x: number) => x.toLocaleString('en-US');
const MACROS = [
  { key: 'protein_g', label: 'Protein', tone: 'accent' },
  { key: 'carbs_g', label: 'Carbs', tone: 'mint' },
  { key: 'fat_g', label: 'Fat', tone: 'blue' },
] as const;

/** Daily ring (kcal) + macro bars against the plan's targets. All numbers are rounded estimates. */
export function FuelCard({ eaten, target, title = 'Fuel today' }: { eaten: Macros | null; target: Macros | null; title?: string }) {
  const kcal = eaten?.kcal ?? 0;
  return (
    <GlassCard style={{ gap: space.md }}>
      <Text style={type.h3}>{title}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <Ring value={kcal} max={target?.kcal ?? 0} />
        <View style={{ flex: 1, gap: space.sm }}>
          {MACROS.map((m) => (
            <View key={m.key} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={type.small}>{m.label}</Text>
                <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>
                  ~{roundMacro(eaten?.[m.key] ?? 0)}{target ? ` / ${roundMacro(target[m.key])}` : ''} g
                </Text>
              </View>
              {target && <ProgressBar value={eaten?.[m.key] ?? 0} max={target[m.key]} label={`${m.label} eaten today`} tone={m.tone} />}
            </View>
          ))}
        </View>
      </View>
      <Text style={type.small}>{target ? `${ESTIMATE}. Targets from your plan.` : `${ESTIMATE}. Finish your profile to see targets.`}</Text>
    </GlassCard>
  );
}

const SIZE = 104;
const STROKE = 10;
function Ring({ value, max }: { value: number; max: number }) {
  const r = (SIZE - STROKE) / 2;
  const c = 2 * Math.PI * r;
  const p = progress(value, max);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={max ? `About ${n(roundKcal(value))} of ${n(max)} kcal eaten today` : `About ${n(roundKcal(value))} kcal eaten today`}
      style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={r} stroke="rgba(255,255,255,0.08)" strokeWidth={STROKE} fill="none" />
        <Circle
          cx={SIZE / 2} cy={SIZE / 2} r={r} stroke={value > max && max > 0 ? color.red : color.accent} strokeWidth={STROKE} fill="none"
          strokeLinecap="round" strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - p)}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      </Svg>
      <Text style={[type.number, { fontSize: 24 }]}>~{n(roundKcal(value))}</Text>
      <Text style={type.small}>{max ? `of ${n(max)} kcal` : 'kcal'}</Text>
    </View>
  );
}
