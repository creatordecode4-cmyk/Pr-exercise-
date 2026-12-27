import { Text, View } from 'react-native';
import { ESTIMATE, roundKcal, roundMacro, type Macros } from '@pr/core';
import { GlassCard } from './GlassCard';
import { ProgressBar } from './ProgressBar';
import { Ring } from './Ring';
import { space, type } from '../theme';

const n = (x: number) => x.toLocaleString('en-US');
const MACROS = [
  { key: 'protein_g', label: 'Protein', tone: 'accent' },
  { key: 'carbs_g', label: 'Carbs', tone: 'mint' },
  { key: 'fat_g', label: 'Fat', tone: 'blue' },
] as const;

/** Daily ring (kcal) + macro bars against the plan's targets. All numbers are rounded estimates. */
export function FuelCard({ eaten, target, title = 'Fuel today' }: { eaten: Macros | null; target: Macros | null; title?: string }) {
  const kcal = eaten?.kcal ?? 0;
  const max = target?.kcal ?? 0;
  return (
    <GlassCard style={{ gap: space.md }}>
      <Text style={type.h3}>{title}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <Ring value={kcal} max={max} warnOver
          label={max ? `About ${n(roundKcal(kcal))} of ${n(max)} kcal eaten today` : `About ${n(roundKcal(kcal))} kcal eaten today`}>
          <Text style={[type.number, { fontSize: 24 }]}>~{n(roundKcal(kcal))}</Text>
          <Text style={type.small}>{max ? `of ${n(max)} kcal` : 'kcal'}</Text>
        </Ring>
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
