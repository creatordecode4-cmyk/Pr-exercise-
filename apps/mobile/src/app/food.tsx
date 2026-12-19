import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { FOOD_CONSENT, macroTargets, roundKcal } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { FuelCard } from '../components/FuelCard';
import { useAuth } from '../lib/auth';
import { useJourney } from '../lib/journey';
import { deleteMeal, useFoodToday } from '../lib/food';
import { color, space, touch, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function Food() {
  const { session, profile } = useAuth();
  const { data: j } = useJourney(profile);
  const { data: day, error, reload } = useFoodToday(session?.user.id);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [delError, setDelError] = useState<string | null>(null);
  const target = j?.targets ? macroTargets(j.targets.kcal, j.targets.proteinG) : null;

  const remove = async (id: string) => {
    if (confirm !== id) { setConfirm(id); return; } // two taps: deleting a meal can't be undone
    setConfirm(null);
    try { await deleteMeal(id); setDelError(null); await reload(); }
    catch (e) { setDelError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <Screen>
      <Heading tab="food" text="Your fuel" highlight="fuel" />
      <FuelCard eaten={day?.totals ?? null} target={target} />

      <GlassCard style={{ gap: space.md }}>
        <Text style={type.h3}>Add a meal</Text>
        <Button label="Scan a meal" onPress={() => router.push('/food-scan?source=camera')}
          icon={<Ionicons name="camera-outline" size={18} color={color.onAccent} />} />
        <Button variant="secondary" label="Choose a photo" onPress={() => router.push('/food-scan?source=library')}
          icon={<Ionicons name="image-outline" size={18} color={color.text} />} />
        <Button variant="secondary" label="Add by hand" onPress={() => router.push('/food-scan?source=manual')}
          icon={<Ionicons name="create-outline" size={18} color={color.text} />} />
        <Text style={type.small}>{FOOD_CONSENT}</Text>
      </GlassCard>

      <View style={{ gap: space.sm }}>
        <Text style={type.label}>Today</Text>
        {error && <ErrorNote what="load meals" error={error} onRetry={reload} />}
        {!day && !error && <ActivityIndicator color={color.accent} accessibilityLabel="Loading meals" />}
        {delError && <ErrorNote what="delete the meal" error={delError} />}
        {day && day.meals.length === 0 && <Text style={type.small}>Nothing logged yet today.</Text>}
        {day?.meals.map((m) => {
          const kcal = m.meal_items.reduce((s, i) => s + Number(i.kcal), 0);
          const time = new Date(m.eaten_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          return (
            <GlassCard key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <Text style={type.h3}>{cap(m.label)} · ~{roundKcal(kcal)} kcal</Text>
                <Text style={type.small} numberOfLines={2}>{time} · {m.meal_items.map((i) => i.name).join(', ')}</Text>
              </View>
              <Pressable
                onPress={() => remove(m.id)}
                accessibilityRole="button"
                accessibilityLabel={confirm === m.id ? `Tap again to delete ${m.label}` : `Delete ${m.label}`}
                style={{ minWidth: touch, minHeight: touch, alignItems: 'center', justifyContent: 'center' }}
              >
                {confirm === m.id
                  ? <Text style={[type.small, { color: color.red }]}>Delete?</Text>
                  : <Ionicons name="trash-outline" size={18} color={color.muted} />}
              </Pressable>
            </GlassCard>
          );
        })}
      </View>
    </Screen>
  );
}
