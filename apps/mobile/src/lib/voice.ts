// Spoken camera instructions (the phone's own text-to-speech, on the phone). One instruction at a time, chosen in core
// (referee/prompt.ts). On by default; the speaker button turns it off and the choice is kept on this phone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';
import { referee } from '@pr/core';

const KEY = 'pr.voicePrompts.v1';
const STEP_MS = 200;

const stop = () => void Speech.stop().catch(() => undefined);

export function useVoiceOn() {
  // null = not read yet: stay quiet rather than talk over a "voice off" choice.
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(KEY).then((v) => { if (live) setOn((was) => was ?? v !== 'off'); }, () => { if (live) setOn((was) => was ?? true); });
    return () => { live = false; };
  }, []);
  const toggle = useCallback(() => setOn((v) => {
    AsyncStorage.setItem(KEY, v === false ? 'on' : 'off').catch(() => undefined);
    return v === false;
  }), []);
  return { on, toggle };
}

/** Shows and speaks the current instruction. `input` null = nothing to say now (a guide is open, or the set runs). */
export function useCameraPrompt(input: referee.PromptInput | null, voiceOn: boolean | null): referee.CameraPrompt | null {
  const [shown, setShown] = useState<referee.CameraPrompt | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const voice = useRef(voiceOn);
  voice.current = voiceOn;
  // With a screen reader on, it speaks (one voice, the user's own speed and language settings).
  const reader = useRef(false);
  useEffect(() => {
    if (Platform.OS === 'web') return; // react-native-web always answers yes
    AccessibilityInfo.isScreenReaderEnabled().then((v) => { reader.current = v; }, () => undefined);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (v) => { reader.current = v; });
    return () => sub.remove();
  }, []);

  const active = input !== null && voiceOn !== null;
  useEffect(() => {
    if (!active) return;
    let state = referee.NEW_PROMPT;
    const step = () => {
      if (!latest.current) return;
      const r = referee.stepPrompt(state, referee.pickPrompt(latest.current), Date.now());
      if (r.state.shown?.text !== state.shown?.text) setShown(r.state.shown);
      state = r.state;
      if (!r.say) return;
      if (reader.current) { AccessibilityInfo.announceForAccessibility(r.say); return; }
      if (!voice.current) return;
      stop(); // never two instructions at once
      // Speech is a help, not a need: a phone without a voice just shows the text.
      try { Speech.speak(r.say, { language: 'en-US' }); } catch { /* shown only */ }
    };
    step();
    const t = setInterval(step, STEP_MS);
    return () => { clearInterval(t); setShown(null); stop(); };
  }, [active]);
  useEffect(() => { if (voiceOn === false) stop(); }, [voiceOn]);
  return shown;
}
