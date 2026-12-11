// One-time camera consent + safety screen, and the daily warm-up reminder. Stored on the device only.
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localToday } from '@pr/core';

// Bump the version when the consent text changes in a way people must see again.
const CONSENT_KEY = 'consent.camera.v1';
const LAST_SET_KEY = 'safety.lastSetDay';

export function useCameraConsent() {
  const [state, setState] = useState<'loading' | 'needed' | 'ok'>('loading');
  useEffect(() => {
    AsyncStorage.getItem(CONSENT_KEY).then((v) => setState(v ? 'ok' : 'needed'), () => setState('needed'));
  }, []);
  const accept = async () => {
    await AsyncStorage.setItem(CONSENT_KEY, new Date().toISOString()).catch(() => {});
    setState('ok');
  };
  return { state, accept };
}

/** True until the first set of the day has started. */
export function useWarmUpDue() {
  const [due, setDue] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(LAST_SET_KEY).then((d) => setDue(d !== localToday()), () => setDue(true));
  }, []);
  return due;
}
export const markSetStarted = () => AsyncStorage.setItem(LAST_SET_KEY, localToday()).catch(() => {});
