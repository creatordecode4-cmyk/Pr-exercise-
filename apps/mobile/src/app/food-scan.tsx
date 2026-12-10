import { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ESTIMATE, FOOD_CONSENT, MEAL_LABELS, kcalRange, macroTargets, mealLabelAt, mealTotals, newItem, roundKcal, searchFoods,
  type MealItem, type MealLabel,
} from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { Field } from '../components/Field';
import { ProgressBar } from '../components/ProgressBar';
import { MealItemRow } from '../components/MealItemRow';
import { useAuth } from '../lib/auth';
import { useJourney } from '../lib/journey';
import { giveFoodConsent, hasFoodConsent, logMeal, pickPhoto, scanPhoto, type Photo } from '../lib/food';
import { color, radius, space, touch, type } from '../theme';

type Phase = 'pick' | 'scanning' | 'review';

export default function FoodScan() {
  const { source } = useLocalSearchParams<{ source?: string }>();
  const manual = source === 'manual';
  const { profile } = useAuth();
  const { data: j } = useJourney(profile);
  const target = j?.targets ? macroTargets(j.targets.kcal, j.targets.proteinG) : null;

  const [phase, setPhase] = useState<Phase>(manual ? 'review' : 'pick');
  const [consent, setConsent] = useState<boolean | null>(null);
  const [keep, setKeep] = useState(false); // photo storage is opt-in, off by default
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [items, setItems] = useState<MealItem[]>([]);
  const [scanId, setScanId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState(manual);
  const [query, setQuery] = useState('');
  const [label, setLabel] = useState<MealLabel>(() => mealLabelAt(new Date().getHours()));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => { hasFoodConsent().then(setConsent); }, []);

  const pick = async (src: 'camera' | 'library') => {
    if (!consent) { await giveFoodConsent(); setConsent(true); } // tapping "Agree and ..." is the consent
    setNotice(null);
    let p: Photo | null;
    try { p = await pickPhoto(src); }
    catch (e) { setNotice(e instanceof Error ? e.message : String(e)); return; }
    if (!p) return; // cancelled
    setPhoto(p);
    setPhase('scanning');
    const r = await scanPhoto(p, keep);
    if (r.ok) {
      setItems(r.items);
      setScanId(r.scanId);
      if (r.items.length === 0) { setNotice('No food found in this photo. Add the items by hand below.'); setSearching(true); }
    } else {
      setNotice(r.message);
      setSearching(true);
    }
    setPhase('review');
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await logMeal(label, items, scanId);
      router.replace('/food');
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  const totals = mealTotals(items);
  const update = (key: string, next: MealItem) => setItems((xs) => xs.map((x) => (x.key === key ? next : x)));

  return (
    <Screen nav={false}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back"
          style={{ minWidth: touch, minHeight: touch, justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={24} color={color.text} />
        </Pressable>
        <Heading text={manual ? 'Add a meal' : 'Scan a meal'} highlight="meal" />
      </View>

      {phase === 'pick' && (
        <GlassCard style={{ gap: space.md }}>
          <Text style={type.h3}>Before you scan</Text>
          <Text style={type.body}>{FOOD_CONSENT}</Text>
          <Chip label={keep ? 'Keep photo: on' : 'Keep photo: off'} selected={keep} onPress={() => setKeep(!keep)}
            icon={<Ionicons name={keep ? 'checkbox' : 'square-outline'} size={14} color={keep ? color.onAccent : color.text} />}
            style={{ alignSelf: 'flex-start' }} />
          <Text style={type.small}>Keep photo saves it privately to your account. Off: it is used for this scan only.</Text>
          <Button label={consent ? 'Take photo' : 'Agree and take photo'} onPress={() => pick('camera')}
            icon={<Ionicons name="camera-outline" size={18} color={color.onAccent} />} />
          <Button variant="secondary" label={consent ? 'Choose a photo' : 'Agree and choose a photo'} onPress={() => pick('library')}
            icon={<Ionicons name="image-outline" size={18} color={color.text} />} />
          <Button variant="secondary" label="Add by hand instead" onPress={() => { setPhase('review'); setSearching(true); }} />
          {notice && <Text accessibilityLiveRegion="polite" style={[type.body, { color: color.red }]}>{notice}</Text>}
        </GlassCard>
      )}

      {photo && phase !== 'pick' && (
        <View style={{ borderRadius: radius.lg, overflow: 'hidden' }}>
          <Image source={{ uri: photo.uri }} accessibilityLabel="Your meal photo" style={{ width: '100%', height: 240 }} resizeMode="cover" />
          {/* Labels list what was detected. The model gives no positions, so they sit along the bottom, not on the food. */}
          <View style={{ position: 'absolute', left: 8, right: 8, bottom: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {phase === 'scanning'
              ? <Chip label="Reading your meal…" />
              : items.map((i) => <Chip key={i.key} label={`${i.name} · ~${roundKcal(i.kcal * i.portion)}`} style={{ backgroundColor: 'rgba(7,11,22,0.75)' }} />)}
          </View>
        </View>
      )}

      {phase === 'review' && (
        <>
          {notice && (
            <GlassCard style={{ borderColor: 'rgba(255,84,112,0.4)' }}>
              <Text accessibilityLiveRegion="polite" style={type.body}>{notice}</Text>
            </GlassCard>
          )}

          <GlassCard style={{ gap: space.sm }}>
            <Text style={type.label}>This meal</Text>
            <Text style={[type.number, { fontSize: 40, color: color.accent }]}>~{roundKcal(totals.kcal).toLocaleString('en-US')} kcal</Text>
            {totals.kcal > 0 && (
              <Text style={type.small}>About {kcalRange(totals.kcal).join('–')} kcal. {ESTIMATE}.</Text>
            )}
            {([['Protein', 'protein_g', 'accent'], ['Carbs', 'carbs_g', 'mint'], ['Fat', 'fat_g', 'blue']] as const).map(([name, k, tone]) => (
              <View key={k} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={type.small}>{name}</Text>
                  <Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>
                    ~{Math.round(totals[k])} g{target ? ` of ${target[k]} g today` : ''}
                  </Text>
                </View>
                {target && <ProgressBar value={totals[k]} max={target[k]} label={`${name} in this meal, share of today's target`} tone={tone} />}
              </View>
            ))}
          </GlassCard>

          {items.map((it) => (
            <MealItemRow key={it.key} item={it} onChange={(next) => update(it.key, next)}
              onDelete={() => setItems((xs) => xs.filter((x) => x.key !== it.key))} />
          ))}

          {searching ? (
            <GlassCard style={{ gap: space.sm }}>
              <Field label="Search foods" value={query} onChangeText={setQuery} placeholder="roti, dal, idli, eggs…" autoCorrect={false} />
              {searchFoods(query).map((f) => (
                <Pressable key={f.name} accessibilityRole="button" accessibilityLabel={`Add ${f.name}, ${f.serving}`}
                  onPress={() => setItems((xs) => [...xs, newItem(f)])}
                  style={{ minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Ionicons name="add-circle-outline" size={20} color={color.accent} />
                  <Text style={[type.body, { flex: 1 }]}>{f.name}</Text>
                  <Text style={type.small}>{f.serving} · ~{roundKcal(f.kcal)} kcal</Text>
                </Pressable>
              ))}
              {query.trim() !== '' && searchFoods(query).length === 0 && (
                <Text style={type.small}>Not in our small list yet. Pick the closest match and edit its name and weight.</Text>
              )}
              <Text style={type.small}>Typical home portions. Adjust with + and − after adding.</Text>
            </GlassCard>
          ) : (
            <Button variant="secondary" label="Add an item" onPress={() => setSearching(true)}
              icon={<Ionicons name="add" size={18} color={color.text} />} />
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {MEAL_LABELS.map((l) => <Chip key={l} label={l[0].toUpperCase() + l.slice(1)} selected={l === label} onPress={() => setLabel(l)} />)}
          </View>
          {saveError && <Text style={[type.body, { color: color.red }]}>Could not log: {saveError}</Text>}
          <Button
            label={saving ? 'Logging…' : items.length ? `Log as ${label}` : 'Add an item to log'}
            onPress={saving || !items.length ? undefined : save}
            style={{ opacity: saving || !items.length ? 0.5 : 1 }}
            icon={<Ionicons name="checkmark" size={18} color={color.onAccent} />}
          />
        </>
      )}
    </Screen>
  );
}
