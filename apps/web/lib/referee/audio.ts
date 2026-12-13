// Rep sounds and spoken cues in the browser. Both optional, both off with the screen's sound/voice toggles.
// The AudioContext must be created from a tap (browser autoplay rules), so call unlock() from the Start button.
import { createVoiceGate } from './feedback';

export type Audio = {
  /** Call from a user tap before the set starts. */
  unlock(): void;
  /** Short high tick = counted rep. Low buzz = rep not counted. */
  beep(kind: 'ok' | 'bad'): void;
  /** Speaks a short cue if the voice gate allows it (max one every ~3 s). Drops it otherwise. */
  say(text: string): void;
  close(): void;
};

export function createAudio(enabled: () => { sound: boolean; voice: boolean }): Audio {
  let ctx: AudioContext | null = null;
  const gate = createVoiceGate();
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

  return {
    unlock() {
      try {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AC && !ctx) ctx = new AC();
        void ctx?.resume();
      } catch { ctx = null; } // no audio: the screen still shows everything
    },
    beep(kind) {
      if (!enabled().sound || !ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'ok' ? 'sine' : 'square';
      osc.frequency.value = kind === 'ok' ? 880 : 196;
      const len = kind === 'ok' ? 0.09 : 0.22;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(kind === 'ok' ? 0.25 : 0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + len + 0.02);
    },
    say(text) {
      if (!enabled().voice || !synth || !gate(text, performance.now())) return;
      synth.cancel(); // never let cues pile up behind each other
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 1.1;
      synth.speak(u);
    },
    close() {
      synth?.cancel();
      void ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
