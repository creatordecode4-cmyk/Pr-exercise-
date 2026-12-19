import { test } from 'node:test';
import assert from 'node:assert/strict';
import { color, contrast } from './theme.ts';
import { web } from './webTheme.ts';

const surfaces = [...web.bgStops, web.bg, web.surface, web.card, web.glassStrong];

test('web: every text colour is AA (4.5:1) on every page stop and card', () => {
  const texts = { text: web.text, muted: web.muted, primary: web.primary, cyanText: web.cyanText, flameText: web.flameText, success: web.success, danger: web.danger, warn: web.warn, blue: web.blue };
  for (const bg of surfaces) for (const [name, fg] of Object.entries(texts)) {
    assert.ok(contrast(fg, bg) >= 4.5, `${name} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
  }
});

test('web: labels are AA on every stop of the primary, goal and battle gradients and on solid fills', () => {
  for (const g of web.primaryGradient) assert.ok(contrast(web.onPrimary, g) >= 4.5, `on ${g}`);
  for (const g of web.goalGradient) assert.ok(contrast(web.onGoal, g) >= 4.5, `on ${g}`);
  for (const g of web.battleGradient) assert.ok(contrast(web.onBattle, g) >= 4.5, `on ${g}`);
  assert.ok(contrast(web.onFill, web.dangerFill) >= 4.5, 'white on danger fill');
});

test('web uses the same core colours as the phone (one look)', () => {
  assert.equal(web.bg, color.bg);
  assert.equal(web.primary, color.accent);
  assert.equal(web.flame, color.battle);
  assert.equal(web.scheme, 'dark');
});

test('web: camera status colours are readable as text on a dark pill', () => {
  // The scrim is translucent over video; check against its darkest realistic backing (black) and a mid-dark video.
  for (const bg of ['#000000', '#2A2A3A']) for (const c of [web.camera.text, web.camera.good, web.camera.warn, web.camera.bad]) {
    assert.ok(contrast(c, bg) >= 4.5, `${c} on ${bg}: ${contrast(c, bg).toFixed(2)}`);
  }
});
