import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { addDays, FOOD_CONSENT, FOODS, localToday, macroTargets, mealMacros, roundKcal } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { FuelCard } from '../components/FuelCard';
import { useAuth } from '../lib/auth';
import { useJourney } from '../lib/journey';
import { deleteMeal, HISTORY_DAYS, useFoodLog, type MealRow } from '../lib/food';
import { color, font, space, touch, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const kcalOf = (m: MealRow) => roundKcal(mealMacros(m).kcal);
/** "Yesterday", or "Fri, 25 Dec". */
const dayName = (date: string) => (date === addDays(localToday(), -1) ? 'Yesterday'
  : new Date(`${date}T12:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }));

export default function Food() {
  const { session, profile } = useAuth();
  const { data: j } = useJourney(profile);
  const { data: log, error, reload } = useFoodLog(session?.user.id);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [delError, setDelError] = useState<string | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const target = j?.targets ? macroTargets(j.targets.kcal, j.targets.proteinG) : null;

  const remove = async (id: string) => {
    if (confirm !== id) { setConfirm(id); return; } // two taps: deleting a meal can't be undone
    setConfirm(null);
    try { await deleteMeal(id); setDelError(null); }
    catch (e) { setDelError(e instanceof Error ? e.message : String(e)); }
    await reload(); // either way: show what the server has
  };
  const meal = (m: MealRow) => <MealCard key={m.id} m={m} asking={confirm === m.id} onDelete={() => void remove(m.id)} />;

  return (
    <Screen>
      <Heading tab="food" text="Your fuel" highlight="fuel" />
      <FuelCard eaten={log?.totals ?? null} target={target} />

      <GlassCard style={{ gap: space.md }}>
        <Text style={type.h3}>Add a meal</Text>
        <Button big label="Add food" onPress={() => router.push('/food-scan?source=manual')}
          icon={<Ionicons name="search" size={20} color={color.onAccent} />} />
        <Text style={type.small}>Pick from {FOODS.length} foods with typical portions.</Text>
        <Button variant="secondary" label="Scan a photo" onPress={() => router.push('/food-scan?source=library')}
          icon={<Ionicons name="image-outline" size={18} color={color.text} />} />
        <Text style={type.small}>{FOOD_CONSENT}</Text>
      </GlassCard>

      <View style={{ gap: space.sm }}>
        <Text style={type.label} accessibilityRole="header">Today</Text>
        {error && <ErrorNote what="load meals" error={error} onRetry={reload} />}
        {!log && !error && <ActivityIndicator color={color.accent} accessibilityLabel="Loading meals" />}
        {delError && <ErrorNote what="delete the meal" error={delError} />}
        {log && log.meals.length === 0 && <Text style={type.small}>Nothing logged yet today.</Text>}
        {log?.meals.map(meal)}
      </View>

      {log && (
        <View style={{ gap: space.sm }}>
          <Text style={type.label} accessibilityRole="header">Last {HISTORY_DAYS} days</Text>
          {log.earlier.length === 0 && <Text style={type.small}>No meals logged on the days before today.</Text>}
          {log.earlier.map((d) => {
            const open = openDay === d.date;
            return (
              <View key={d.date} style={{ gap: space.sm }}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} onPress={() => setOpenDay(open ? null : d.date)}
                  accessibilityLabel={`${dayName(d.date)}, about ${roundKcal(d.totals.kcal)} kcal, ${d.meals.length} ${d.meals.length === 1 ? 'meal' : 'meals'}`}>
                  <GlassCard style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch }}>
                    <Text style={[type.body, { flex: 1, fontFamily: font.bodyBold }]}>{dayName(d.date)}</Text>
                    <Text style={type.small}>~{roundKcal(d.totals.kcal).toLocaleString('en-US')} kcal · P ~{Math.round(d.totals.protein_g)} g</Text>
                    <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={color.muted} />
                  </GlassCard>
                </Pressable>
                {open && d.meals.map(meal)}
              </View>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

function MealCard({ m, asking, onDelete }: { m: MealRow; asking: boolean; onDelete: () => void }) {
  const time = new Date(m.eaten_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const icon = { minWidth: touch, minHeight: touch, alignItems: 'center', justifyContent: 'center' } as const;
  return (
    <GlassCard style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { fontFamily: font.bodyBold }]}>{cap(m.label)} · ~{kcalOf(m)} kcal</Text>
        <Text style={type.small} numberOfLines={2}>{time} · {m.meal_items.map((i) => i.name).join(', ')}</Text>
      </View>
      <Pressable onPress={() => router.push(`/food-scan?meal=${m.id}`)} accessibilityRole="button" accessibilityLabel={`Edit ${m.label}, ${time}`} style={icon}>
        <Ionicons name="create-outline" size={20} color={color.accent} />
      </Pressable>
      <Pressable onPress={onDelete} accessibilityRole="button" accessibilityLabel={asking ? `Tap again to delete ${m.label}` : `Delete ${m.label}, ${time}`} style={icon}>
        {asking ? <Text style={[type.small, { color: color.red }]}>Delete?</Text> : <Ionicons name="trash-outline" size={18} color={color.muted} />}
      </Pressable>
    </GlassCard>
  );
}
