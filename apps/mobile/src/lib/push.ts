// Push: permission + device token (asked from Settings, never on first launch) and per-type settings.
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { DEFAULT_PREFS, friendlyError, type PushPrefs } from '@pr/core';
import { supabase } from './supabase';

/** Returns null on success, else a sentence for the user. */
export async function enablePush(): Promise<string | null> {
  if (Platform.OS === 'web') return 'Notifications work in the phone app, not in the browser.';
  if (!Device.isDevice) return 'Notifications need a real phone (not a simulator).';
  if (!supabase) return 'Backend not configured.';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Battles and summaries', importance: Notifications.AndroidImportance.DEFAULT });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return 'Notifications are off for this app. Turn them on in your phone settings.';
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return 'Push is not set up in this build yet (no EAS project id).';
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    const { error } = await supabase.rpc('register_push_token', { p_token: token });
    return error ? friendlyError(error) : null;
  } catch (e) {
    return friendlyError(e);
  }
}

/** Tap on a battle notification opens that battle. Call once at startup (native only). */
export function listenForTaps() {
  if (Platform.OS === 'web') return () => {};
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const battle = r.notification.request.content.data?.battle;
    if (typeof battle === 'string' && /^[0-9a-f-]{36}$/i.test(battle)) router.push(`/battle-result/${battle}`);
  });
  return () => sub.remove();
}

export function usePushPrefs(userId: string | undefined) {
  const [prefs, setPrefs] = useState<PushPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!supabase || !userId) return;
    const { data, error } = await supabase.from('notification_prefs').select('*').eq('user_id', userId).maybeSingle();
    setError(error ? friendlyError(error) : null);
    if (!error) setPrefs({ ...DEFAULT_PREFS, tz: deviceTz(), ...(data ?? {}) });
  }, [userId]);
  useEffect(() => { load(); }, [load]);

  /** Optimistic: shows the change at once, rolls back if the save fails. */
  const save = async (patch: Partial<PushPrefs>) => {
    if (!supabase || !userId || !prefs) return;
    const before = prefs;
    const next = { ...prefs, ...patch, tz: deviceTz() };
    setPrefs(next);
    const { user_id: _, updated_at: __, ...row } = next as PushPrefs & { user_id?: string; updated_at?: string };
    const { error } = await supabase.from('notification_prefs').upsert({ user_id: userId, ...row });
    if (error) { setPrefs(before); setError(friendlyError(error)); } else setError(null);
  };
  return { prefs, error, save, reload: load };
}

const deviceTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};
