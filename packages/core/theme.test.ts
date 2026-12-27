import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  contrast, DEFAULT_THEME_MODE, parseThemeMode, PHONE_DEFAULT_THEME_MODE, phoneThemes, resolveTheme, TAB_HEADER, THEME_MODES, THEME_NAMES, THEME_STORAGE_KEY, themes, touch,
} from './theme.ts';

const hex = (s: string) => /^#[0-9A-F]{6}$/i.test(s);
/** An rgba() colour laid over a solid hex background, as a solid hex. */
const over = (rgba: string, bg: string) => {
  const [r, g, b, a] = rgba.match(/[\d.]+/g)!.map(Number);
  const base = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  return '#' + [r, g, b].map((v, i) => Math.round(v * a + base[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
};

test('contrast maths matches WCAG reference values', () => {
  assert.equal(Math.round(contrast('#000000', '#FFFFFF') * 10) / 10, 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});

test('both themes have exactly the same token keys, none empty', () => {
  const keys = (o: object) => Object.keys(o).sort();
  for (const part of ['color', 'glass', 'shadow'] as const) {
    assert.deepEqual(keys(themes.purple[part]), keys(themes.dark[part]), part);
    for (const n of THEME_NAMES) for (const [k, v] of Object.entries(themes[n][part])) {
      assert.ok(v !== '' && v !== undefined && v !== null, `${n}.${part}.${k}`);
    }
  }
  assert.deepEqual(Object.keys(themes).sort(), [...THEME_NAMES].sort());
  for (const n of THEME_NAMES) assert.equal(themes[n].name, n);
});

for (const [n, c] of [...THEME_NAMES.map((k) => [k, themes[k].color] as const), ['phone dark', phoneThemes.dark.color] as const]) {
  test(`${n}: every text colour is AA (4.5:1) on the page and on cards`, () => {
    for (const bg of [c.bg, c.surface, c.surfaceRaised]) {
      assert.ok(hex(bg), `${bg} must be solid for the maths`);
      for (const [name, fg] of Object.entries({ text: c.text, muted: c.muted, accent: c.accent, battle: c.battle, mint: c.mint, red: c.red, blue: c.blue })) {
        assert.ok(contrast(fg, bg) >= 4.5, `${n} ${name} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
      }
    }
  });
  test(`${n}: labels are AA on accent and battle fills, every gradient stop, and the solid fills`, () => {
    for (const g of [c.accentFill, ...c.accentGradient]) assert.ok(contrast(c.onAccent, g) >= 4.5, `${n} onAccent on ${g}`);
    for (const g of [c.battleFill, ...c.battleGradient]) assert.ok(contrast(c.onBattle, g) >= 4.5, `${n} onBattle on ${g}`);
    for (const g of [c.redFill, c.blueFill]) assert.ok(contrast(c.onFill, g) >= 4.5, `${n} white on ${g}`);
    assert.ok(contrast(c.onBattle, c.mintFill) >= 4.5, `${n} onBattle on mintFill`);
  });
  test(`${n}: accent and battle are kept apart; camera text stays white for video`, () => {
    assert.notEqual(c.accent, c.battle);
    assert.notEqual(c.accentFill, c.battleFill);
    assert.equal(c.camText, '#FFFFFF');
    // Straight on the (black) camera area: white and the soft white both pass AA.
    assert.ok(contrast(c.camText, '#000000') >= 4.5);
    assert.ok(contrast(over(c.camMuted, '#000000'), '#000000') >= 4.5, `${n} camMuted on black`);
    // The round camera button keeps its white icon at 3:1 (non-text) even over a white wall.
    assert.ok(contrast(c.camText, over(c.camButton, '#FFFFFF')) >= 3, `${n} camButton over white`);
    // The battle countdown drawn on the video stays bright over a dark picture.
    assert.ok(contrast(c.battleFill, '#000000') >= 4.5, `${n} countdown on black`);
    // Text on the camera panel: the panel is opaque enough to read as its own colour.
    const alpha = Number(c.scrim.match(/,\s*([\d.]+)\)$/)?.[1]);
    assert.ok(alpha >= 0.85, `${n} scrim alpha ${alpha}`);
  });
}

test('purple: the old web purple look, lime never used', () => {
  const P = themes.purple;
  assert.equal(P.color.bg, '#E8ECFF');
  assert.equal(P.color.text, '#1E1B4B');
  assert.equal(P.color.accent, '#6342E0');
  assert.equal(P.color.onAccent, '#FFFFFF');
  assert.equal(P.color.card, 'rgba(255,255,255,0.62)');
  assert.equal(P.color.cardBorder, 'rgba(255,255,255,0.75)');
  assert.ok(!JSON.stringify(P).includes('C8F031'), 'no lime in Purple');
  assert.notEqual(P.shadow.cardSoft, 'none');
});

test('purple: inputs and buttons keep a visible outline (3:1 on white and on the card)', () => {
  const P = themes.purple;
  for (const bg of ['#FFFFFF', P.color.surface]) assert.ok(contrast(over(P.glass.border, bg), bg) >= 3, `on ${bg}`);
});

test('theme mode: default is Purple, bad or old saved values fall back to Purple, Match phone follows the device', () => {
  assert.equal(DEFAULT_THEME_MODE, 'purple');
  assert.deepEqual([...THEME_MODES], ['purple', 'dark', 'system']);
  assert.equal(THEME_STORAGE_KEY, 'pr.theme.v1');
  for (const m of THEME_MODES) assert.equal(parseThemeMode(m), m);
  for (const bad of [null, undefined, '', 'Dark', 'light', 'blue', 3, {}]) assert.equal(parseThemeMode(bad), 'purple');
  assert.equal(resolveTheme('purple', true), 'purple');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'purple');
  assert.equal(resolveTheme('system', null), 'purple');
});

test('phone: black and lime by default, a saved choice still wins; the web default and dark colours do not change', () => {
  assert.equal(PHONE_DEFAULT_THEME_MODE, 'dark');
  assert.equal(parseThemeMode(null, PHONE_DEFAULT_THEME_MODE), 'dark');
  assert.equal(parseThemeMode('junk', PHONE_DEFAULT_THEME_MODE), 'dark');
  assert.equal(parseThemeMode('purple', PHONE_DEFAULT_THEME_MODE), 'purple');
  assert.equal(phoneThemes.purple, themes.purple);
  assert.equal(themes.dark.color.accent, '#C8F031');
  assert.deepEqual(Object.keys(phoneThemes.dark.color).sort(), Object.keys(themes.dark.color).sort());
});

test('phone touch target is at least 48 px', () => assert.ok(touch >= 48));

test('each main tab has its own header icon; only Battle uses the battle accent', () => {
  const icons = Object.values(TAB_HEADER).map((t) => t.icon);
  assert.equal(new Set(icons).size, icons.length);
  for (const [k, t] of Object.entries(TAB_HEADER)) assert.equal(t.tone, k === 'battle' ? 'battle' : 'accent', k);
});
