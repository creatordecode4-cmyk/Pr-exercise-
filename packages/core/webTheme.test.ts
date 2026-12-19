import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, THEME_NAMES, themes } from './theme.ts';
import { webCamera, webThemes } from './webTheme.ts';

test('web: both themes have the same keys', () => {
  assert.deepEqual(Object.keys(webThemes.light).sort(), Object.keys(webThemes.dark).sort());
});

for (const n of THEME_NAMES) {
  const w = webThemes[n];
  const surfaces = [...w.bgStops, w.bg, w.surface, w.card, w.glassStrong];
  test(`web ${n}: every text colour is AA (4.5:1) on every page stop and card`, () => {
    const texts = { text: w.text, muted: w.muted, primary: w.primary, cyanText: w.cyanText, flameText: w.flameText, success: w.success, danger: w.danger, warn: w.warn, blue: w.blue };
    for (const bg of surfaces) for (const [name, fg] of Object.entries(texts)) {
      assert.ok(contrast(fg, bg) >= 4.5, `${n} ${name} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
    }
  });
  test(`web ${n}: labels are AA on the primary, goal and battle fills`, () => {
    for (const g of w.primaryGradient) assert.ok(contrast(w.onPrimary, g) >= 4.5, `on ${g}`);
    for (const g of w.goalGradient) assert.ok(contrast(w.onGoal, g) >= 4.5, `on ${g}`);
    for (const g of [w.battleFill, ...w.battleGradient]) assert.ok(contrast(w.onBattle, g) >= 4.5, `on ${g}`);
    assert.ok(contrast(w.onFill, w.dangerFill) >= 4.5, 'white on danger fill');
  });
  test(`web ${n} uses the phone's colours`, () => {
    assert.equal(w.primary, themes[n].color.accent);
    assert.equal(w.flame, themes[n].color.battle);
    assert.equal(w.scheme, n);
  });
}

test('web light: dark text on a light page (the old lavender look), white cards', () => {
  assert.ok(contrast(webThemes.light.text, webThemes.light.bg) > 12);
  assert.equal(webThemes.light.card, '#FFFFFF');
});

test('web: camera status colours are readable as text on a dark pill (same in both themes)', () => {
  for (const bg of ['#000000', '#2A2A3A']) for (const c of [webCamera.text, webCamera.good, webCamera.warn, webCamera.bad]) {
    assert.ok(contrast(c, bg) >= 4.5, `${c} on ${bg}: ${contrast(c, bg).toFixed(2)}`);
  }
});
