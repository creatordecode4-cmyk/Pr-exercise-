// Food data for the app: choosing a photo, the food-scan server call, meal logging and today's totals.
// The vision model is called ONLY by the food-scan edge function; the app never holds an AI key.
import { track } from './telemetry';
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { localToday, mealsByDay, newItem, SCAN_FALLBACK, scanMessage, ZERO, type FoodHistoryDay, type Macros, type MealItem, type MealLabel } from '@pr/core';
import {
  deleteMeal as deleteMealIn, loadMeal as loadMealIn, loadMeals, logMeal as logMealIn, midnight, updateMeal as updateMealIn, type MealRow, type SavedMeal,
} from '@pr/data';
import { supabase } from './supabase';

const need = () => {
  if (!supabase) throw new Error('Backend not configured');
  return supabase;
};

// ---------- photo ----------

export type Photo = { uri: string; base64: string };
const MAX_SIDE = 1024;

/** Photo library (the camera is only for battles) -> JPEG, longest side at most 1024 px (keeps uploads ~150-300 KB). null = cancelled. */
export async function pickPhoto(): Promise<Photo | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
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

/** Never throws: any failure becomes a friendly message, and the screen switches to manual add. */
export async function scanPhoto(photo: Photo, keep: boolean): Promise<ScanResult> {
  try {
    const { data, error } = await need().functions.invoke('food-scan', {
      body: { image: photo.base64, media_type: 'image/jpeg', keep },
    });
    // Non-2xx (rate limit, too large...): the server still sends a friendly message in the body.
    let body = data;
    const res = error ? (error as { context?: Partial<Response> }).context : undefined;
    if (error) body = await res?.json?.().catch(() => null);
    track('food.scanned', { ok: body?.ok === true, kept: keep, reason: typeof body?.reason === 'string' ? body.reason : 'none' });
    if (body?.ok === true && Array.isArray(body.items) && typeof body.scan_id === 'string') {
      return { ok: true, scanId: body.scan_id, items: body.items.map(newItem) };
    }
    return { ok: false, message: scanMessage(res?.status ?? null, body) };
  } catch {
    return { ok: false, message: SCAN_FALLBACK };
  }
}

// ---------- meals ----------

export const logMeal = (label: MealLabel, items: MealItem[], scanId: string | null) => logMealIn(need(), label, items, scanId);

export const loadMeal = (id: string) => loadMealIn(need(), id);
export const updateMeal = (before: SavedMeal, label: MealLabel, items: MealItem[]) => updateMealIn(need(), before, label, items);
export const deleteMeal = (id: string) => deleteMealIn(need(), id);

export type { MealRow, SavedMeal } from '@pr/data';
/** Days shown in the meal history, today included. */
export const HISTORY_DAYS = 7;
export type FoodLog = { meals: MealRow[]; totals: Macros; /** The days before today that have meals, newest first. */ earlier: FoodHistoryDay[] };

/** Today's meals (the phone's local day) with their totals, and the last days. Reloads on focus. */
export function useFoodLog(me: string | undefined) {
  const [data, setData] = useState<FoodLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!me || !supabase) return;
    try {
      const days = mealsByDay(await loadMeals(supabase, midnight(HISTORY_DAYS - 1)));
      const today = days.find((d) => d.date === localToday());
      setData({ meals: today?.meals ?? [], totals: today?.totals ?? ZERO, earlier: days.filter((d) => d !== today) });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [me]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return { data, error, reload };
}
