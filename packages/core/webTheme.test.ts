import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, THEME_NAMES, themes } from './theme.ts';
import { webCamera, webThemes } from './webTheme.ts';

test('web: both themes have the same keys', () => {
  assert.deepEqual(Object.keys(webThemes.purple).sort(), Object.keys(webThemes.dark).sort());
});

for (const n of THEME_NAMES) {
  const w = webThemes[n];
  // Solid surfaces text sits on (translucent glass is checked as `surface`, the glass flattened over the page).
  const surfaces = [...w.bgStops, w.bg, w.surface, w.glassSolid];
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

test('web purple: the exact old look from commit 2a6a515', () => {
  const w = webThemes.purple;
  assert.deepEqual([...w.bgStops], ['#EFEBFF', '#E8ECFF', '#E0F0FF']);
  assert.equal(w.bg, '#E8ECFF');
  assert.equal(w.text, '#1E1B4B');
  assert.equal(w.muted, '#545175');
  assert.equal(w.primary, '#6342E0');
  assert.deepEqual([...w.primaryGradient], ['#6A4BEE', '#4A35C9']);
  assert.deepEqual([...w.goalGradient], ['#5B3FE0', '#2F5BD0']);
  assert.deepEqual([...w.ringGradient], ['#8B5CF6', '#22C3E6']);
  assert.equal(w.card, 'rgba(255,255,255,0.62)');
  assert.equal(w.border, 'rgba(255,255,255,0.75)');
  assert.equal(w.blur, 18);
});

test('web: camera status colours are readable as text on a dark pill (same in both themes)', () => {
  for (const bg of ['#000000', '#2A2A3A']) for (const c of [webCamera.text, webCamera.good, webCamera.warn, webCamera.bad]) {
    assert.ok(contrast(c, bg) >= 4.5, `${c} on ${bg}: ${contrast(c, bg).toFixed(2)}`);
  }
});
