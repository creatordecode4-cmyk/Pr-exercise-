import { test } from 'node:test';
import assert from 'node:assert/strict';
import { color, contrast, surface, surfaceRaised } from './theme.ts';

test('contrast maths matches WCAG reference values', () => {
  assert.equal(Math.round(contrast('#000000', '#FFFFFF') * 10) / 10, 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});

test('every text color is readable (WCAG AA 4.5:1) on the page and on cards', () => {
  for (const bg of [color.bg, surface, surfaceRaised]) {
    for (const [name, fg] of Object.entries({ text: color.text, muted: color.muted, accent: color.accent, mint: color.mint, red: color.red, blue: color.blue })) {
      assert.ok(contrast(fg, bg) >= 4.5, `${name} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
    }
  }
  assert.ok(contrast(color.onAccent, color.accent) >= 4.5, 'button label on accent');
  // Gradient ends too: the label sits on the whole gradient.
  for (const g of color.accentGradient) assert.ok(contrast(color.onAccent, g) >= 4.5, `label on ${g}`);
});
