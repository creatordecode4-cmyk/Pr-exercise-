import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { roundGrams, roundKcal, scaled, stepPortion, withGrams, PORTION_MAX, PORTION_MIN, type MealItem } from '@pr/core';
import { GlassCard } from './GlassCard';
import { color, font, glass, radius, space, touch, type } from '../theme';

type Props = { item: MealItem; onChange: (i: MealItem) => void; onDelete: () => void };

/** One meal line: editable name and weight, portion - / +, delete. Every change goes up so totals recompute. */
export function MealItemRow({ item, onChange, onDelete }: Props) {
  const s = scaled(item);
  const [grams, setGrams] = useState(String(roundGrams(s.grams)));
  useEffect(() => setGrams(String(roundGrams(s.grams))), [s.grams]);
  const commitGrams = () => {
    const next = withGrams(item, Number(grams.replace(',', '.')));
    if (next === item) setGrams(String(roundGrams(s.grams))); // bad input: put the old value back
    else onChange(next);
  };
  const unsure = item.confidence !== null && item.confidence < 0.5;

  return (
    <GlassCard style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <TextInput
          value={item.name}
          onChangeText={(name) => onChange({ ...item, name })}
          maxLength={80}
          accessibilityLabel="Item name"
          style={{ flex: 1, minHeight: touch, color: color.text, fontFamily: font.bodyBold, fontSize: 16 }}
        />
        <Pressable onPress={onDelete} accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`}
          style={{ minWidth: touch, minHeight: touch, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close" size={20} color={color.muted} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {item.grams > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={type.small}>~</Text>
            <TextInput
              value={grams}
              onChangeText={setGrams}
              onBlur={commitGrams}
              onSubmitEditing={commitGrams}
              keyboardType="decimal-pad"
              accessibilityLabel={`Weight of ${item.name} in grams`}
              style={{
                width: 64, minHeight: touch, borderRadius: radius.md, borderWidth: glass.borderWidth, borderColor: glass.border,
                textAlign: 'center', color: color.text, fontFamily: font.body, fontSize: 16, fontVariant: ['tabular-nums'],
              }}
            />
            <Text style={type.small}>g</Text>
          </View>
        ) : null}
        <Text style={[type.small, { flex: 1, fontVariant: ['tabular-nums'] }]}>
          ~{roundKcal(s.kcal)} kcal · P {Math.round(s.protein_g)} · C {Math.round(s.carbs_g)} · F {Math.round(s.fat_g)}
          {unsure ? <Text style={{ color: color.red }}>  · unsure</Text> : null}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text style={type.small}>Portion</Text>
        <Step icon="remove" label={`Less ${item.name}`} disabled={item.portion <= PORTION_MIN} onPress={() => onChange(stepPortion(item, -1))} />
        <Text accessibilityLabel={`Portion ${item.portion} times`} style={[type.h3, { minWidth: 52, textAlign: 'center', fontVariant: ['tabular-nums'] }]}>
          {item.portion}×
        </Text>
        <Step icon="add" label={`More ${item.name}`} disabled={item.portion >= PORTION_MAX} onPress={() => onChange(stepPortion(item, 1))} />
      </View>
    </GlassCard>
  );
}

function Step({ icon, label, disabled, onPress }: { icon: 'add' | 'remove'; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={{
        width: touch, height: touch, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
        backgroundColor: glass.fill, borderWidth: glass.borderWidth, borderColor: glass.border, opacity: disabled ? 0.4 : 1,
      }}
    >
      <Ionicons name={icon} size={20} color={color.text} />
    </Pressable>
  );
}
