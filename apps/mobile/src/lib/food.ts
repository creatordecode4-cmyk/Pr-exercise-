// Food data for the app: choosing a photo, the food-scan server call, adding food and today's list.
// The vision model is called ONLY by the food-scan edge function; the app never holds an AI key.
import { track } from './telemetry';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  addFailed, addSaved, EMPTY_FOOD_DAY, FOOD_LABEL, foodOn, loaded, newItem, removed, SCAN_FALLBACK, scanMessage, tapAdd,
  type Food, type FoodDay, type MealItem, type Removal,
} from '@pr/core';
import { deleteFood, loadMeals, logMeal, midnight } from '@pr/data';
import { useWorkoutDate } from './practice';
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

// ---------- today's food ----------

/** Adds scanned foods. Resolves only when the server confirmed them. */
export const logFood = (items: MealItem[], scanId: string | null) => logMeal(need(), FOOD_LABEL, items, scanId);

// One list for the whole app, so a tap still saving when you leave Food is neither lost nor shown wrong on Home.
let day: FoodDay = EMPTY_FOOD_DAY;
let owner: string | undefined;
let tick = 0; // stamps saves and loads, so a slow load can't undo a newer save
const listeners = new Set<() => void>();
const put = (next: FoodDay) => { day = next; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

async function load(me: string): Promise<void> {
  if (owner !== me) { owner = me; put(EMPTY_FOOD_DAY); }
  const started = ++tick;
  const meals = await loadMeals(need(), midnight());
  if (owner === me) put(loaded(day, meals, started));
}

/** + on a food: in the total at once, "saving" until the server says yes. A failure takes it out again (day.failed). */
export async function addFood(food: Food): Promise<void> {
  const me = owner, key = ++tick;
  if (!me || !day.meals) return;
  put(tapAdd(day, key, food, new Date()));
  try {
    const meal = await logMeal(need(), FOOD_LABEL, [newItem(food)]);
    if (owner === me) put(addSaved(day, key, meal, ++tick));
  } catch {
    if (owner !== me) return;
    put(addFailed(day, key));
    await load(me).catch(() => {}); // the answer may have been lost on the way back: show what the server really has
  }
}

/** Deletes a line, or the last add (Undo). Throws when the server did not confirm; the list then shows what it has. */
export async function removeFood(r: Removal): Promise<void> {
  const me = owner;
  try {
    await deleteFood(need(), r);
    if (me && owner === me) put(removed(day, r));
  } catch (e) {
    if (me && owner === me) await load(me).catch(() => {});
    throw e;
  }
}

/** Today's food by the phone's local date (it turns over at midnight, also while the app is open). Reloads on focus. */
export function useFoodToday(me: string | undefined) {
  const s = useSyncExternalStore(subscribe, () => day, () => day);
  const date = useWorkoutDate();
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!me || !supabase) return;
    try { await load(me); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [me]);
  useFocusEffect(useCallback(() => { void reload(); }, [reload, date])); // date: a new day loads again
  const mine = owner === me && s.meals !== null;
  return { data: mine ? foodOn(s, date) : null, failed: mine ? s.failed : [], last: mine ? s.last : null, error, reload };
}
