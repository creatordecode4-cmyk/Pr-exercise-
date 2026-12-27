// Scan a photo of food, check what was read, then add it to today's food. Adding by hand is on the Food screen.
import { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  ESTIMATE, FOOD_CONSENT, friendlyError, kcalRange, macroTargets, mealTotals, roundKcal, type MealItem,
} from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { ProgressBar } from '../components/ProgressBar';
import { MealItemRow } from '../components/MealItemRow';
import { useAuth } from '../lib/auth';
import { useJourney } from '../lib/journey';
import { giveFoodConsent, hasFoodConsent, logFood, pickPhoto, scanPhoto, type Photo } from '../lib/food';
import { color, radius, space, touch, type } from '../theme';

type Phase = 'pick' | 'scanning' | 'review';
/** Back to the Food screen this was opened from, never a second copy on top of it. */
const toFood = () => router.dismissTo('/food');

export default function FoodScan() {
  const { profile } = useAuth();
  const { data: j } = useJourney(profile);
  const target = j?.targets ? macroTargets(j.targets.kcal, j.targets.proteinG) : null;

  const [phase, setPhase] = useState<Phase>('pick');
  const [consent, setConsent] = useState<boolean | null>(null);
  const [keep, setKeep] = useState(false); // photo storage is opt-in, off by default
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [items, setItems] = useState<MealItem[]>([]);
  const [scanId, setScanId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => { hasFoodConsent().then(setConsent); }, []);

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
      if (r.items.length === 0) setNotice('No food found in this photo. Add the items by hand below.');
    } else setNotice(r.message);
    setPhase('review');
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await logFood(items, scanId);
      toFood();
    } catch (e) {
      setSaveError(friendlyError(e));
      setSaving(false);
    }
  };

  const totals = mealTotals(items);
  const update = (key: string, next: MealItem) => setItems((xs) => xs.map((x) => (x.key === key ? next : x)));
  return (
    <Screen nav={false} footer={phase !== 'review' ? undefined : (
      <View style={{ gap: space.sm }}>
        {saveError && <Text accessibilityLiveRegion="assertive" style={[type.body, { color: color.red }]}>Not added: {saveError}</Text>}
        {items.length > 0 && (
          <Button label={saving ? 'Saving…' : `Add ${items.length} ${items.length === 1 ? 'item' : 'items'} · ~${roundKcal(totals.kcal)} kcal`}
            onPress={saving ? undefined : save} style={{ opacity: saving ? 0.5 : 1 }}
            icon={<Ionicons name="checkmark" size={18} color={color.onAccent} />} />
        )}
        {items.length === 0 && <Button label="Add by hand" onPress={toFood} />}
      </View>
    )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : toFood())} accessibilityRole="button" accessibilityLabel="Back"
          style={{ minWidth: touch, minHeight: touch, justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={24} color={color.text} />
        </Pressable>
        <Heading text="Scan food" highlight="food" />
      </View>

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
          <Button variant="secondary" label="Add by hand instead" onPress={toFood} />
          {notice && <Text accessibilityLiveRegion="polite" style={[type.body, { color: color.red }]}>{notice}</Text>}
        </GlassCard>
      )}

      {photo && phase !== 'pick' && (
        <View style={{ borderRadius: radius.lg, overflow: 'hidden' }}>
          <Image source={{ uri: photo.uri }} accessibilityLabel="Your food photo" style={{ width: '100%', height: 240 }} resizeMode="cover" />
          {/* Labels list what was detected. The model gives no positions, so they sit along the bottom, not on the food. */}
          <View style={{ position: 'absolute', left: 8, right: 8, bottom: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {phase === 'scanning'
              ? <Chip label="Reading your photo…" style={{ backgroundColor: color.scrim }} />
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

          {items.map((it) => (
            <MealItemRow key={it.key} item={it} onChange={(next) => update(it.key, next)}
              onDelete={() => setItems((xs) => xs.filter((x) => x.key !== it.key))} />
          ))}

          {items.length > 0 && <GlassCard style={{ gap: space.sm }}>
            <Text style={type.label}>In this photo</Text>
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
                {target && <ProgressBar value={totals[k]} max={target[k]} label={`${name} in this photo, share of today's target`} tone={tone} />}
              </View>
            ))}
          </GlassCard>}
        </>
      )}
    </Screen>
  );
}
