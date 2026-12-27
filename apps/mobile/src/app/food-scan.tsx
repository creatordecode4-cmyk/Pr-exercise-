// Add a meal (search the built-in food list, works offline), scan a photo, or edit a logged meal (?meal=<id>).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ESTIMATE, FOOD_CONSENT, FOODS, MEAL_LABELS, PORTION_MAX, kcalRange, macroTargets, mealLabelAt, mealTotals, newItem, roundKcal, searchFoods,
  type MealItem, type MealLabel,
} from '@pr/core';
import { PartlySaved } from '@pr/data';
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
import { ErrorNote } from '../components/ErrorNote';
import { giveFoodConsent, hasFoodConsent, loadMeal, logMeal, pickPhoto, scanPhoto, updateMeal, type Photo, type SavedMeal } from '../lib/food';
import { color, radius, space, touch, type } from '../theme';

type Phase = 'loading' | 'pick' | 'scanning' | 'review';
/** log_meal takes at most this many lines. */
const MAX_ITEMS = 30;

export default function FoodScan() {
  const { source, meal: mealId } = useLocalSearchParams<{ source?: string; meal?: string }>();
  const manual = source === 'manual';
  const { profile } = useAuth();
  const { data: j } = useJourney(profile);
  const target = j?.targets ? macroTargets(j.targets.kcal, j.targets.proteinG) : null;

  const [phase, setPhase] = useState<Phase>(mealId ? 'loading' : manual ? 'review' : 'pick');
  /** The logged meal being edited, as the server has it. */
  const [saved, setSaved] = useState<SavedMeal | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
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

  const open = useCallback(async () => {
    if (!mealId) return;
    try {
      const m = await loadMeal(mealId);
      if (!m) throw new Error('This meal is not there any more.');
      setSaved(m); setItems(m.items); setLabel(m.label); setLoadError(null); setPhase('review');
    } catch (e) { setLoadError(e instanceof Error ? e.message : String(e)); }
  }, [mealId]);
  useEffect(() => { void open(); }, [open]);

  const pick = async () => {
    if (!consent) { await giveFoodConsent(); setConsent(true); } // tapping "Agree and ..." is the consent
    setNotice(null);
    let p: Photo | null;
    try { p = await pickPhoto(); }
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
      if (saved) await updateMeal(saved, label, items);
      else await logMeal(label, items, scanId);
      router.replace('/food');
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      // Some of the edit may have landed: show what the server has now, not what we hoped for.
      if (e instanceof PartlySaved) { setPhase('loading'); await open(); setSaveError(`${why} The meal here is what the server has now. Check it and save again.`); }
      else setSaveError(saved ? `${why} Nothing was changed. Try again.` : why);
      setSaving(false);
    }
  };

  const totals = mealTotals(items);
  const full = items.length >= MAX_ITEMS;
  const add = (f: (typeof FOODS)[number]) => setItems((xs) => {
    // Same food again = one portion more on its line.
    const i = xs.findIndex((x) => x.name === f.name && x.portion + 1 <= PORTION_MAX);
    return i >= 0 ? xs.map((x, k) => (k === i ? { ...x, portion: x.portion + 1 } : x)) : xs.length < MAX_ITEMS ? [...xs, newItem(f)] : xs;
  });
  const found = searchFoods(query, all || query.trim() ? FOODS.length : 8);
  const title = mealId ? 'Edit meal' : manual ? 'Add a meal' : 'Scan a meal';
  const update = (key: string, next: MealItem) => setItems((xs) => xs.map((x) => (x.key === key ? next : x)));
  const searchFirst = !saved && !photo;
  const rows = items.map((it) => (
    <MealItemRow key={it.key} item={it} onChange={(next) => update(it.key, next)}
      onDelete={() => setItems((xs) => xs.filter((x) => x.key !== it.key))} />
  ));
  const list = searching ? (
      <GlassCard style={{ gap: space.sm }}>
        <Field label="Search foods" value={query} onChangeText={setQuery} placeholder="roti, dal, idli, eggs…" autoCorrect={false} />
        {found.map((f) => (
          <Pressable key={f.name} accessibilityRole="button" onPress={() => add(f)}
            accessibilityLabel={`Add ${f.name}, ${f.serving}, estimate ${roundKcal(f.kcal)} kcal, ${Math.round(f.protein_g)} grams protein`}
            style={({ pressed }) => ({ minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: space.sm, opacity: pressed ? 0.6 : 1 })}>
            <Ionicons name={items.some((x) => x.name === f.name) ? 'checkmark-circle' : 'add-circle-outline'} size={24} color={color.accent} />
            <View style={{ flex: 1 }}>
              <Text style={type.body}>{f.name}</Text>
              <Text style={type.small}>{f.serving} · ~{roundKcal(f.kcal)} kcal · ~{Math.round(f.protein_g)} g protein</Text>
            </View>
            <Text style={[type.small, { fontSize: 11 }]}>estimate</Text>
          </Pressable>
        ))}
        {query.trim() !== '' && found.length === 0 && (
          <Text style={type.small}>Not in our list yet. Pick the closest match and edit its name and weight.</Text>
        )}
        {!query.trim() && !all && <Button variant="secondary" label={`Show all ${FOODS.length} foods`} onPress={() => setAll(true)} />}
        {full && <Text style={[type.small, { color: color.red }]}>A meal holds at most {MAX_ITEMS} foods. Log this one, then add another.</Text>}
        <Text style={type.small}>Typical home portions. Adjust with + and − after adding.</Text>
      </GlassCard>
    ) : (
      <Button variant="secondary" label="Add an item" onPress={() => setSearching(true)}
        icon={<Ionicons name="add" size={18} color={color.text} />} />
    );

  return (
    <Screen nav={false} footer={phase !== 'review' ? undefined : (
      <View style={{ gap: space.sm }}>
        {saveError && <Text accessibilityLiveRegion="assertive" style={[type.body, { color: color.red }]}>Could not {saved ? 'save' : 'log'}: {saveError}</Text>}
        <Button
          label={saving ? 'Saving…' : !items.length ? 'Add an item first' : saved ? 'Save changes' : `Log ${label} · ${items.length} ${items.length === 1 ? 'item' : 'items'} · ~${roundKcal(totals.kcal)} kcal`}
          onPress={saving || !items.length ? undefined : save}
          style={{ opacity: saving || !items.length ? 0.5 : 1 }}
          icon={<Ionicons name="checkmark" size={18} color={color.onAccent} />}
        />
      </View>
    )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back"
          style={{ minWidth: touch, minHeight: touch, justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={24} color={color.text} />
        </Pressable>
        <Heading text={title} highlight="meal" />
      </View>

      {phase === 'loading' && (loadError ? <ErrorNote what="load this meal" error={loadError} onRetry={open} />
        : <ActivityIndicator color={color.accent} accessibilityLabel="Loading the meal" />)}

      {phase === 'pick' && (
        <GlassCard style={{ gap: space.md }}>
          <Text style={type.h3}>Before you scan</Text>
          <Text style={type.body}>{FOOD_CONSENT}</Text>
          <Chip label={keep ? 'Keep photo: on' : 'Keep photo: off'} selected={keep} onPress={() => setKeep(!keep)}
            icon={<Ionicons name={keep ? 'checkbox' : 'square-outline'} size={14} color={keep ? color.onAccent : color.text} />}
            style={{ alignSelf: 'flex-start' }} />
          <Text style={type.small}>Keep photo saves it privately to your account. Off: it is used for this scan only.</Text>
          <Button label={consent ? 'Choose a photo' : 'Agree and choose a photo'} onPress={() => pick()}
            icon={<Ionicons name="image-outline" size={18} color={color.onAccent} />} />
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
              ? <Chip label="Reading your meal…" style={{ backgroundColor: color.scrim }} />
              : items.map((i) => <Chip key={i.key} label={`${i.name} · ~${roundKcal(i.kcal * i.portion)}`} style={{ backgroundColor: color.scrim }} />)}
          </View>
        </View>
      )}

      {phase === 'review' && (
        <>
          {notice && (
            <GlassCard tone="red">
              <Text accessibilityLiveRegion="polite" style={type.body}>{notice}</Text>
            </GlassCard>
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {MEAL_LABELS.map((l) => <Chip key={l} label={l[0].toUpperCase() + l.slice(1)} selected={l === label} onPress={() => setLabel(l)} />)}
          </View>
          {/* Adding by hand: the list stays put under your finger. Editing or a scan: check the items first. */}
          {searchFirst ? <>{list}{rows}</> : <>{rows}{list}</>}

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

        </>
      )}
    </Screen>
  );
}
