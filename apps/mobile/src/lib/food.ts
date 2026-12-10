// Food data for the app: photo capture, the food-scan server call, meal logging and today's totals.
// The vision model is called ONLY by the food-scan edge function; the app never holds an AI key.
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { addMacros, newItem, toLogRows, ZERO, type Macros, type MealItem, type MealLabel } from '@pr/core';
import { supabase } from './supabase';

const need = () => {
  if (!supabase) throw new Error('Backend not configured');
  return supabase;
};

// ---------- photo ----------

export type Photo = { uri: string; base64: string };
const MAX_SIDE = 1024;

/** Camera or library -> JPEG, longest side at most 1024 px (keeps uploads ~150-300 KB). null = cancelled. */
export async function pickPhoto(source: 'camera' | 'library'): Promise<Photo | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera permission is off. Turn it on in Settings, or choose a photo instead.');
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  const ctx = ImageManipulator.manipulate(a.uri);
  // Only shrink, never upscale. Unknown size (0) -> resize by width to be safe.
  if (!a.width || !a.height || Math.max(a.width, a.height) > MAX_SIDE) {
    ctx.resize(a.height > a.width ? { height: MAX_SIDE } : { width: MAX_SIDE });
  }
  const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  if (!out.base64) throw new Error('Could not read the photo.');
  return { uri: out.uri, base64: out.base64.replace(/^data:image\/\w+;base64,/, '') };
}

// ---------- scan ----------

const CONSENT_KEY = 'food-consent-v1';
export const hasFoodConsent = async () => (await AsyncStorage.getItem(CONSENT_KEY)) === 'yes';
export const giveFoodConsent = () => AsyncStorage.setItem(CONSENT_KEY, 'yes');

export type ScanResult = { ok: true; scanId: string; items: MealItem[] } | { ok: false; message: string };
const SCAN_FALLBACK = 'We could not read this meal right now. Add the items by hand below.';

/** Never throws: any failure becomes a friendly message, and the screen switches to manual add. */
export async function scanPhoto(photo: Photo, keep: boolean): Promise<ScanResult> {
  try {
    const { data, error } = await need().functions.invoke('food-scan', {
      body: { image: photo.base64, media_type: 'image/jpeg', keep },
    });
    // Non-2xx (rate limit, too large...): the server still sends a friendly message in the body.
    let body = data;
    if (error) body = await (error as { context?: Response }).context?.json?.().catch(() => null);
    if (body?.ok === true && Array.isArray(body.items) && typeof body.scan_id === 'string') {
      return { ok: true, scanId: body.scan_id, items: body.items.map(newItem) };
    }
    return { ok: false, message: typeof body?.message === 'string' ? body.message : SCAN_FALLBACK };
  } catch {
    return { ok: false, message: SCAN_FALLBACK };
  }
}

// ---------- meals ----------

export async function logMeal(label: MealLabel, items: MealItem[], scanId: string | null) {
  const { data, error } = await need().rpc('log_meal', { p_label: label, p_items: toLogRows(items), p_scan: scanId });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function deleteMeal(id: string) {
  const { error } = await need().from('meals').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

type ItemRow = Macros & { name: string };
export type MealRow = { id: string; label: MealLabel; eaten_at: string; meal_items: ItemRow[] };
export type FoodDay = { meals: MealRow[]; totals: Macros };

/** Today's meals (local midnight onwards) and their totals. Reloads on focus. */
export function useFoodToday(me: string | undefined) {
  const [data, setData] = useState<FoodDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!me || !supabase) return;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const { data: rows, error: e } = await supabase
      .from('meals')
      .select('id, label, eaten_at, meal_items (name, kcal, protein_g, carbs_g, fat_g)')
      .gte('eaten_at', start.toISOString())
      .order('eaten_at', { ascending: true });
    if (e) { setError(e.message); return; }
    const meals = (rows ?? []) as MealRow[];
    // numeric columns can arrive as strings; Number() keeps the sums honest.
    const totals = meals.flatMap((m) => m.meal_items).reduce((t, i) => addMacros(t, {
      kcal: Number(i.kcal), protein_g: Number(i.protein_g ?? 0), carbs_g: Number(i.carbs_g ?? 0), fat_g: Number(i.fat_g ?? 0),
    }), ZERO);
    setData({ meals, totals });
    setError(null);
  }, [me]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return { data, error, reload };
}
