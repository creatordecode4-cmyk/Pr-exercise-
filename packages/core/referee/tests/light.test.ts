// Lighting check (support/light.ts): backlit / too dark from a small grey picture, hysteresis, shadow-lift table.
// SYNTHETIC pictures (flat areas plus noise), not camera frames.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyBox, createLightState, liftTable, measureLight, SUPPORT, toGrey, type Frame } from '../index.ts';

const W = 96, H = 128;
const BOX = { x0: 0.35, y0: 0.2, x1: 0.65, y1: 0.9 };
/** A picture: `bg` everywhere, `person` inside BOX, a little noise. */
function picture(bg: number, person: number, seed = 1): Uint8ClampedArray {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return (s >>> 16) / 65536 - 0.5; };
  const g = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = (x + 0.5) / W, fy = (y + 0.5) / H;
    const inside = fx >= BOX.x0 && fx <= BOX.x1 && fy >= BOX.y0 && fy <= BOX.y1;
    g[y * W + x] = (inside ? person : bg) + 12 * rnd();
  }
  return g;
}

test('a dark person against a bright window = backlit, not dark', () => {
  const s = measureLight(picture(235, 35), W, H, BOX);
  assert.equal(s.backlit, true, JSON.stringify(s));
  assert.equal(s.dark, false);
  assert.ok(s.contrast > 0.6);
});

test('even room light = neither', () => {
  const s = measureLight(picture(140, 110), W, H, BOX);
  assert.equal(s.backlit, false, JSON.stringify(s));
  assert.equal(s.dark, false);
});

test('a dim room = dark (and not backlit: nothing bright behind)', () => {
  const s = measureLight(picture(25, 18), W, H, BOX);
  assert.equal(s.dark, true, JSON.stringify(s));
  assert.equal(s.backlit, false);
});

test('a light-clothed person in front of a bright wall is NOT backlit', () => {
  assert.equal(measureLight(picture(230, 200), W, H, BOX).backlit, false);
});

test('nobody seen: the middle of the picture stands in for the box', () => {
  const s = measureLight(picture(235, 35), W, H, null);
  assert.equal(s.box, 'centre');
});

test('state: on after ON_SAMPLES in a row, off after OFF_SAMPLES (shown once, not toggled)', () => {
  const st = createLightState();
  const bad = measureLight(picture(235, 35), W, H, BOX), good = measureLight(picture(140, 110), W, H, BOX);
  for (let i = 1; i < SUPPORT.LIGHT.ON_SAMPLES; i++) assert.equal(st.push(bad).backlit, false);
  assert.equal(st.push(bad).backlit, true);
  // One good sample among bad ones does not turn it off.
  assert.equal(st.push(good).backlit, true);
  assert.equal(st.push(bad).backlit, true);
  for (let i = 1; i < SUPPORT.LIGHT.OFF_SAMPLES; i++) assert.equal(st.push(good).backlit, true);
  assert.equal(st.push(good).backlit, false);
});

test('shadow lift table: lifts dark values, keeps order, black stays near black and white stays white', () => {
  const t = liftTable();
  for (let i = 1; i < 256; i++) assert.ok(t[i] >= t[i - 1]);
  assert.ok(t[30] > 30 * 1.5, `30 -> ${t[30]}`);
  assert.ok(t[255] === 255);
  assert.ok(t[0] < 20);
});

test('body box from the joints (low visibility allowed), padded; too few joints = null', () => {
  const f: Frame = { t: 0, j: { left_shoulder: [0.2, 0.3, 0, 0.35], right_shoulder: [0.35, 0.3, 0, 0.3], left_hip: [0.22, 0.7, 0, 0.3] } };
  const b = bodyBox(f, 9 / 16)!;
  assert.ok(b.x0 < 0.2 / (9 / 16) && b.x1 > 0.35 / (9 / 16) && b.y0 < 0.3 && b.y1 > 0.7);
  assert.equal(bodyBox({ t: 0, j: { nose: [0.3, 0.2, 0, 0.9] } }, 9 / 16), null);
});

test('grey from RGBA (Rec. 709)', () => {
  const g = toGrey([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
  assert.deepEqual([...g], [255, 0, 54]);
});
