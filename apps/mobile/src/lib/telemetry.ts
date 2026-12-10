// Anonymous events + scrubbed error messages into public.app_events (via log_event). No user id is
// stored with them; the server only counts calls per user per day. Off switch: Settings.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { scrub } from '@pr/core';
import { supabase } from './supabase';

const OFF_KEY = 'analytics.off';
let off: boolean | null = null; // cached after the first read
export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';
const platform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';

export async function analyticsOff(): Promise<boolean> {
  if (off === null) off = (await AsyncStorage.getItem(OFF_KEY).catch(() => null)) === '1';
  return off;
}
export async function setAnalyticsOff(v: boolean) {
  off = v;
  await AsyncStorage.setItem(OFF_KEY, v ? '1' : '0').catch(() => {});
}

type Props = Record<string, string | number | boolean>;

/** Fire and forget. Telemetry must never throw into the app or block it. */
async function send(kind: 'event' | 'error', name: string, props: Props) {
  try {
    if (!supabase || (await analyticsOff())) return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) return; // signed out: the server would refuse anyway
    await supabase.rpc('log_event', { p_kind: kind, p_name: name, p_props: props, p_app_version: APP_VERSION, p_platform: platform });
  } catch { /* ignore */ }
}

/** Event names: lowercase words joined by dots, e.g. "set.finished". Props: no names, emails or ids. */
export const track = (name: string, props: Props = {}) => { void send('event', name, props); };

export function reportError(e: unknown, where = 'unknown') {
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  void send('error', 'error', { where: scrub(where).slice(0, 40), message: scrub(msg) });
}

/** Crashes and unhandled errors anywhere in JS. Call once at startup. */
export function installErrorHandler() {
  const g = globalThis as any;
  // Web: browser errors never reach metro's ErrorUtils shim, so listen on window instead.
  if (Platform.OS !== 'web' && g.ErrorUtils?.setGlobalHandler) {
    const prev = g.ErrorUtils.getGlobalHandler?.();
    g.ErrorUtils.setGlobalHandler((e: unknown, fatal?: boolean) => {
      reportError(e, fatal ? 'fatal' : 'global');
      prev?.(e, fatal);
    });
  } else if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('error', (ev) => reportError(ev.error ?? ev.message, 'window'));
    window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason, 'promise'));
  }
}
