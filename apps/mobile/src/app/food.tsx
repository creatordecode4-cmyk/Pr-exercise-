// Food: today's total, search, tap + to add, today's list. A tap counts at once and says "Saving…" until the server confirms.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ESTIMATE, FOODS, friendlyError, roundKcal, searchFoods, type FoodLine } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { Field } from '../components/Field';
import { ErrorNote } from '../components/ErrorNote';
import { useAuth } from '../lib/auth';
import { useJourney } from '../lib/journey';
import { addFood, removeFood, useFoodToday } from '../lib/food';
import { color, font, space, touch, type } from '../theme';

/** Foods shown before you search, so today's list stays close. */
const SHORT_LIST = 6;
/** The "added" bar leaves by itself; the food can still be deleted in the list. */
const UNDO_MS = 8000;
const n = (x: number) => x.toLocaleString('en-US');

export default function Food() {
  const { session, profile } = useAuth();
  const { data: j } = useJourney(profile);
  const { data: today, failed, last, error, reload } = useFoodToday(session?.user.id);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [delError, setDelError] = useState<string | null>(null);
  const [hidden, setHidden] = useState<number | null>(null);
  const kcal = today ? roundKcal(today.totals.kcal) : null;
  const bar = last && last.key !== hidden ? last : null;

  useEffect(() => {
    if (!last?.meal) return;
    const t = setTimeout(() => setHidden(last.key), UNDO_MS);
    return () => clearTimeout(t);
  }, [last?.key, last?.meal]);

  const remove = async (name: string, what: FoodLine['remove']) => {
    if (deleting) return;
    setConfirm(null);
    setDeleting(name);
    setDelError(null);
    try { await removeFood(what); }
    catch (e) { setDelError(`${name} was not deleted. ${friendlyError(e)}`); }
    setDeleting(null);
  };

  const found = searchFoods(query, all || query.trim() ? FOODS.length : SHORT_LIST);
  const footer = failed.length > 0 ? (
    <View style={{ gap: space.sm }} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Text style={[type.body, { color: color.red }]}>Not saved: {failed.map((f) => f.name).join(', ')}. The server did not confirm. Check Today's food, then try again.</Text>
      <Button label="Try again" onPress={() => failed.forEach((f) => void addFood(f))} />
    </View>
  ) : bar ? (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch }}>
      <Text style={[type.body, { flex: 1 }]}>
        {bar.meal ? `${bar.name} added` : `Saving ${bar.name}…`}{kcal !== null ? ` · today ~${n(kcal)} kcal` : ''}
      </Text>
      {bar.meal && !deleting && (
        <Button variant="secondary" label="Undo" a11yLabel={`Undo ${bar.name}`} onPress={() => void remove(bar.name, { meals: [bar.meal!], items: [] })} />
      )}
    </View>
  ) : undefined;

  return (
    <Screen footer={footer}>
      <Heading tab="food" text="Your food" highlight="food" />

      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.label}>Today</Text>
        <View style={{ flexDirection: 'row', gap: space.lg }}>
          <Total label="Calories" value={kcal === null ? null : `~${n(kcal)}`} of={j?.targets ? `of ${n(j.targets.kcal)} kcal` : 'kcal'} />
          <Total label="Protein" value={today ? `~${Math.round(today.totals.protein_g)} g` : null} of={j?.targets ? `of ${j.targets.proteinG} g` : ''} />
        </View>
        <Text style={type.small}>{ESTIMATE}.</Text>
      </GlassCard>
      {error && <ErrorNote what="load today's food" error={error} onRetry={reload} />}

      <View style={{ gap: space.sm }}>
        <Field label="Search foods" value={query} onChangeText={setQuery} placeholder="roti, dal, idli, eggs…" autoCorrect={false} />
        <Chip label="Scan a photo" onPress={() => router.push('/food-scan')} style={{ alignSelf: 'flex-start' }}
          icon={<Ionicons name="image-outline" size={14} color={color.text} />} />
      </View>

      <GlassCard style={{ gap: space.xs }}>
        <Text style={type.small}>Typical portions. All values are estimates.</Text>
        {found.map((f) => {
          const have = today?.lines.find((l) => l.name === f.name)?.quantity;
          return (
            <Pressable key={f.name} disabled={!today} accessibilityRole="button" accessibilityState={{ disabled: !today }} onPress={() => void addFood(f)}
              accessibilityLabel={`Add ${f.name}, ${f.serving}, estimate ${roundKcal(f.kcal)} kcal, ${Math.round(f.protein_g)} grams protein${have ? `, ${have} today` : ''}`}
              style={({ pressed }) => ({ minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: space.sm, opacity: pressed || !today ? 0.5 : 1 })}>
              <View style={{ flex: 1 }}>
                <Text style={type.body}>{f.name}</Text>
                <Text style={type.small}>{f.serving} · ~{roundKcal(f.kcal)} kcal · ~{Math.round(f.protein_g)} g protein</Text>
              </View>
              {have !== undefined && <Text style={[type.body, { fontFamily: font.bodyBold, color: color.accent }]}>×{have}</Text>}
              <Ionicons name="add-circle" size={32} color={color.accent} />
            </Pressable>
          );
        })}
        {found.length === 0 && <Text style={type.small}>Not in our list yet. Pick the closest match.</Text>}
        {!query.trim() && <Button variant="secondary" label={all ? 'Show fewer' : `Show all ${FOODS.length} foods`} onPress={() => setAll(!all)} />}
      </GlassCard>

      <View style={{ gap: space.sm }}>
        <Text style={type.label} accessibilityRole="header">Today's food</Text>
        {!today && !error && <ActivityIndicator color={color.accent} accessibilityLabel="Loading today's food" />}
        {delError && <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[type.body, { color: color.red }]}>{delError}</Text>}
        {today?.lines.length === 0 && <Text style={type.small}>Nothing yet today. Tap + to add a food.</Text>}
        {today?.lines.map((l) => (
          <Line key={l.name} l={l} asking={confirm === l.name} deleting={deleting === l.name}
            onDelete={() => (confirm === l.name ? void remove(l.name, l.remove) : setConfirm(l.name))} />
        ))}
      </View>
    </Screen>
  );
}

function Total({ label, value, of }: { label: string; value: string | null; of: string }) {
  return (
    <View accessible accessibilityLabel={`${label} today: ${value ?? 'not loaded'} ${of}`} style={{ flex: 1 }}>
      <Text style={type.small}>{label}</Text>
      <Text style={[type.number, { fontSize: 36, color: color.accent }]}>{value ?? '–'}</Text>
      <Text style={type.small}>{of}</Text>
    </View>
  );
}

/** Delete takes two taps: a whole line can't be brought back. Not while a tap on it is still saving. */
function Line({ l, asking, deleting, onDelete }: { l: FoodLine; asking: boolean; deleting: boolean; onDelete: () => void }) {
  return (
    <GlassCard style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { fontFamily: font.bodyBold }]}>{l.name} ×{l.quantity}</Text>
        <Text style={type.small}>~{n(roundKcal(l.kcal))} kcal · ~{Math.round(l.protein_g)} g protein · estimate</Text>
      </View>
      {l.saving || deleting ? <Text style={type.small}>{deleting ? 'Deleting…' : 'Saving…'}</Text> : (
        <Pressable onPress={onDelete} accessibilityRole="button" accessibilityLabel={asking ? `Tap again to delete ${l.name}` : `Delete ${l.name}`}
          style={{ minWidth: touch, minHeight: touch, alignItems: 'center', justifyContent: 'center' }}>
          {asking ? <Text style={[type.small, { color: color.red }]}>Delete?</Text> : <Ionicons name="trash-outline" size={18} color={color.muted} />}
        </Pressable>
      )}
    </GlassCard>
  );
}
