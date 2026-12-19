import { test } from 'node:test';
import assert from 'node:assert/strict';
import { color, contrast, surface, surfaceRaised, TAB_HEADER, touch } from './theme.ts';

test('contrast maths matches WCAG reference values', () => {
  assert.equal(Math.round(contrast('#000000', '#FFFFFF') * 10) / 10, 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});

test('every text color is readable (WCAG AA 4.5:1) on the page and on cards', () => {
  for (const bg of [color.bg, surface, surfaceRaised]) {
    for (const [name, fg] of Object.entries({ text: color.text, muted: color.muted, accent: color.accent, battle: color.battle, mint: color.mint, red: color.red, blue: color.blue })) {
      assert.ok(contrast(fg, bg) >= 4.5, `${name} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
    }
  }
  // Labels sit on the whole gradient, so every stop counts.
  for (const g of color.accentGradient) assert.ok(contrast(color.onAccent, g) >= 4.5, `label on ${g}`);
  for (const g of color.battleGradient) assert.ok(contrast(color.onBattle, g) >= 4.5, `label on ${g}`);
  for (const g of [color.redFill, color.blueFill]) assert.ok(contrast(color.onFill, g) >= 4.5, `white on ${g}`);
});

test('near-black page, one lime accent, orange kept apart for battle/streak', () => {
  assert.ok(contrast(color.bg, '#000000') < 1.15, 'page is near-black');
  assert.notEqual(color.accent, color.battle);
  // The two accents must not be confused: clearly different hue.
  assert.ok(Math.abs(parseInt(color.accent.slice(1, 3), 16) - parseInt(color.battle.slice(1, 3), 16)) > 40);
});

test('phone touch target is at least 48 px', () => assert.ok(touch >= 48));

test('each main tab has its own header icon; only Battle uses the battle accent', () => {
  const icons = Object.values(TAB_HEADER).map((t) => t.icon);
  assert.equal(new Set(icons).size, icons.length);
  for (const [k, t] of Object.entries(TAB_HEADER)) assert.equal(t.tone, k === 'battle' ? 'battle' : 'accent', k);
});
