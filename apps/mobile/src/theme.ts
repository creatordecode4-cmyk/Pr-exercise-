// The only place for design tokens. Components read from here, never hard-code colors/sizes.
// Two themes (Dark = black and lime, the default; Purple) live in @pr/core. `color`, `glass`, `shadow` and `type` below are LIVE objects:
// applyTheme() swaps their values in place, and the root layout re-mounts the screens so they re-read them.
import type { TextStyle } from 'react-native';
import { phoneThemes, type Glass, type Palette, type Shadow, type ThemeName } from '@pr/core';

export { radius, space, TAB_HEADER, touch, type TabKey } from '@pr/core';

export const color: Palette = { ...phoneThemes.dark.color };
export const glass: Glass = { ...phoneThemes.dark.glass };
export const shadow: Shadow = { ...phoneThemes.dark.shadow };

/** Font family names, matching the keys loaded in app/_layout.tsx. */
export const font = {
  heading: 'BarlowCondensed_700Bold',
  headingBlack: 'BarlowCondensed_800ExtraBold',
  body: 'PlusJakartaSans_400Regular',
  bodyBold: 'PlusJakartaSans_700Bold',
  highlight: 'InstrumentSerif_400Regular_Italic',
  /** Slanted title on the new black and lime screens. */
  title: 'PlusJakartaSans_800ExtraBold_Italic',
} as const;

export const type = {
  h1: { fontFamily: font.headingBlack, fontSize: 44, lineHeight: 46, color: color.text },
  h2: { fontFamily: font.heading, fontSize: 32, lineHeight: 36, color: color.text },
  h3: { fontFamily: font.heading, fontSize: 21, lineHeight: 25, color: color.text },
  title: { fontFamily: font.title, fontSize: 26, lineHeight: 34, color: color.text },
  body: { fontFamily: font.body, fontSize: 15, lineHeight: 22, color: color.text },
  small: { fontFamily: font.body, fontSize: 13, lineHeight: 18, color: color.muted },
  label: {
    fontFamily: font.bodyBold,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: color.muted,
  },
  /** Numbers: condensed + tabular figures so digits don't jump. */
  number: {
    fontFamily: font.headingBlack,
    fontSize: 28,
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
} satisfies Record<string, TextStyle>;

let active: ThemeName = 'dark';
export const activeTheme = () => active;

/** Swap every live token to `name`. Callers must re-render (the root layout re-mounts on change). */
export function applyTheme(name: ThemeName) {
  active = name;
  Object.assign(color, phoneThemes[name].color);
  Object.assign(glass, phoneThemes[name].glass);
  Object.assign(shadow, phoneThemes[name].shadow);
  type.h1.color = type.h2.color = type.h3.color = type.title.color = type.body.color = type.number.color = color.text;
  type.small.color = type.label.color = color.muted;
}
