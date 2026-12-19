// The only place for design tokens. Components read from here, never hard-code colors/sizes.
import type { TextStyle } from 'react-native';

export { color, glass, radius, space, surface, surfaceRaised, TAB_HEADER, touch, type TabKey } from '@pr/core';
import { color } from '@pr/core';

/** Font family names, matching the keys loaded in app/_layout.tsx. */
export const font = {
  heading: 'BarlowCondensed_700Bold',
  headingBlack: 'BarlowCondensed_800ExtraBold',
  body: 'PlusJakartaSans_400Regular',
  bodyBold: 'PlusJakartaSans_700Bold',
  highlight: 'InstrumentSerif_400Regular_Italic',
} as const;

export const type = {
  h1: { fontFamily: font.headingBlack, fontSize: 44, lineHeight: 46, color: color.text },
  h2: { fontFamily: font.heading, fontSize: 32, lineHeight: 36, color: color.text },
  h3: { fontFamily: font.heading, fontSize: 21, lineHeight: 25, color: color.text },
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
