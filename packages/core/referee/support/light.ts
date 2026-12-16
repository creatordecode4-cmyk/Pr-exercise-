// Lighting check for the camera referee (pure maths; the web app feeds it a small grey copy of the video frame every
// LIGHT.SAMPLE_MS). Why: a real set filmed against a bright window (Dec 2026) showed the user as a dark silhouette;
// the pose points flickered at low confidence, counting never started and the screen did not say why.
// Thresholds: config.ts SUPPORT.LIGHT. Unit-tested in tests/light.test.ts.
import type { Frame } from '../types.ts';
import { SUPPORT } from './config.ts';

/** A box in picture fractions (0..1 of width and height). */
export type LightBox = { x0: number; y0: number; x1: number; y1: number };

export type LightSample = {
  /** Mean luminance of the whole frame, 0..1. */
  mean: number;
  /** Mean luminance inside the person's box. */
  person: number;
  /** The bright part (BRIGHT_PCT percentile) of the ring around the box. */
  ring: number;
  /** Michelson contrast between the ring's bright part and the person: (ring - person) / (ring + person). */
  contrast: number;
  /** The person is much darker than a bright background (a window behind them). */
  backlit: boolean;
  /** The whole picture is too dark. */
  dark: boolean;
  /** Where the box came from: the landmarks, or the middle of the picture when nobody is seen. */
  box: 'body' | 'centre';
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * The person's box from the joints the model placed (any visibility above 0.2: in a silhouette they are low), padded
 * by BOX_PAD. x in the frame runs 0..aspect. null when fewer than 3 joints.
 */
export function bodyBox(f: Frame, aspect: number): LightBox | null {
  const pts = Object.values(f.j).filter((l) => l && l[3] > 0.2) as [number, number, number, number][];
  if (pts.length < 3) return null;
  const xs = pts.map((p) => p[0] / aspect), ys = pts.map((p) => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = SUPPORT.LIGHT.BOX_PAD, pw = (x1 - x0) * pad + 0.02, ph = (y1 - y0) * pad + 0.02;
  x0 = clamp01(x0 - pw); x1 = clamp01(x1 + pw); y0 = clamp01(y0 - ph); y1 = clamp01(y1 + ph);
  return x1 - x0 > 0.02 && y1 - y0 > 0.02 ? { x0, y0, x1, y1 } : null;
}

/** Luminance (Rec. 709, 0..255) of RGBA pixels into one grey value per pixel. */
export function toGrey(rgba: ArrayLike<number>, out?: Uint8ClampedArray): Uint8ClampedArray {
  const n = rgba.length >> 2, g = out && out.length === n ? out : new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) g[i] = 0.2126 * rgba[4 * i] + 0.7152 * rgba[4 * i + 1] + 0.0722 * rgba[4 * i + 2];
  return g;
}

/**
 * Measures a grey picture (`w` x `h`, values 0..255). `box` = the person (null: the middle 40% stands in). The ring is
 * the box grown by RING of its size on each side, minus the box.
 */
export function measureLight(grey: ArrayLike<number>, w: number, h: number, box: LightBox | null): LightSample {
  const c = SUPPORT.LIGHT;
  const b = box ?? { x0: 0.3, y0: 0.3, x1: 0.7, y1: 0.7 };
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const r = { x0: clamp01(b.x0 - c.RING * bw), y0: clamp01(b.y0 - c.RING * bh), x1: clamp01(b.x1 + c.RING * bw), y1: clamp01(b.y1 + c.RING * bh) };
  let all = 0, inSum = 0, inN = 0;
  const ring: number[] = [];
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const v = grey[y * w + x] / 255, fx = (x + 0.5) / w;
      all += v;
      const inBox = fx >= b.x0 && fx <= b.x1 && fy >= b.y0 && fy <= b.y1;
      if (inBox) { inSum += v; inN++; } else if (fx >= r.x0 && fx <= r.x1 && fy >= r.y0 && fy <= r.y1) ring.push(v);
    }
  }
  const mean = w * h ? all / (w * h) : 0;
  const person = inN ? inSum / inN : mean;
  ring.sort((p, q) => p - q);
  const bright = ring.length ? ring[Math.min(ring.length - 1, Math.floor(c.BRIGHT_PCT * ring.length))] : mean;
  const contrast = bright + person > 0 ? (bright - person) / (bright + person) : 0;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    mean: r3(mean), person: r3(person), ring: r3(bright), contrast: r3(contrast),
    backlit: bright >= c.BACKLIT_BG && person <= c.BACKLIT_RATIO * bright,
    dark: mean < c.DARK_MEAN,
    box: box ? 'body' : 'centre',
  };
}

export type LightState = { backlit: boolean; dark: boolean; last: LightSample | null };

/** On after ON_SAMPLES bad samples in a row, off after OFF_SAMPLES good ones: the tip shows once, it does not toggle. */
export function createLightState() {
  let state: LightState = { backlit: false, dark: false, last: null };
  let run = { backlit: 0, dark: 0 };
  const c = () => SUPPORT.LIGHT;
  return {
    push(s: LightSample): LightState {
      const next = { ...state, last: s };
      for (const k of ['backlit', 'dark'] as const) {
        if (s[k] === state[k]) run[k] = 0;
        else if (++run[k] >= (s[k] ? c().ON_SAMPLES : c().OFF_SAMPLES)) { next[k] = s[k]; run[k] = 0; }
      }
      state = next;
      return state;
    },
    get value(): LightState { return state; },
    reset() { state = { backlit: false, dark: false, last: null }; run = { backlit: 0, dark: 0 }; },
  };
}

/**
 * Shadow lift table (0..255 in, 0..255 out): gamma LIFT_GAMMA (lifts dark values), then a light contrast boost about
 * the middle. Applied only to the copy of the frame given to the pose model, never to the preview.
 */
export function liftTable(gamma: number = SUPPORT.LIGHT.LIFT_GAMMA, contrast: number = SUPPORT.LIGHT.LIFT_CONTRAST): Uint8ClampedArray {
  const t = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) t[i] = Math.round(255 * clamp01(0.5 + contrast * (Math.pow(i / 255, gamma) - 0.5)));
  return t;
}
