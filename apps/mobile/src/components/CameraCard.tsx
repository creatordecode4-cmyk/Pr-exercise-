// The one card over the camera before a set: never taller than 30% of the screen, and it folds to one line, so you can
// see your whole body. The instruction and the button stay put; anything longer scrolls inside.
import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { referee } from '@pr/core';
import { color, font, glass, radius, space, touch } from '../theme';

/** Share of the camera screen the card may cover. */
export const CARD_MAX = '30%';
/** Bigger text sizes still grow, but not so far that the button is pushed out of the card. */
const MAX_FONT = 1.3;

const ICON: Record<referee.PromptId, keyof typeof Ionicons.glyphMap> = {
  wait: 'hourglass-outline', enter: 'enter-outline', whole: 'body-outline', back: 'arrow-undo-outline', feet: 'footsteps-outline',
  head: 'person-outline', middle: 'move-outline', closer: 'arrow-redo-outline', side: 'sync-outline', shoulders: 'body-outline',
  light: 'sunny-outline', clear: 'eye-outline', steady: 'phone-portrait-outline', ready: 'checkmark-circle', hold: 'checkmark-circle', face: 'person-outline', arms: 'hand-left-outline', pushup: 'body-outline', lock: 'arrow-up-circle-outline',
};

export type CardFold = { folded: boolean; toggle: () => void };

export function CameraCard({ prompt, title, fold, footer, footerWhenFolded = false, children }: {
  /** The one instruction to follow now. */
  prompt: referee.CameraPrompt | null;
  /** Shown when there is no instruction (e.g. a one-time guide). */
  title?: string;
  fold: CardFold;
  footer?: ReactNode;
  /** Keep the button when folded (it can be pressed now). */
  footerWhenFolded?: boolean;
  children?: ReactNode;
}) {
  const good = prompt?.id === 'ready' || prompt?.id === 'hold';
  const text = prompt?.text ?? title ?? '';
  return (
    <View testID="camera-card" style={{ position: 'absolute', left: space.md, right: space.md, bottom: space.md, maxHeight: CARD_MAX, overflow: 'hidden',
      backgroundColor: color.scrim, borderColor: glass.border, borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {prompt && <Ionicons name={ICON[prompt.id]} size={24} color={good ? color.mint : color.accent} />}
        <Text testID="camera-prompt" maxFontSizeMultiplier={MAX_FONT} numberOfLines={2}
          style={{ flex: 1, fontFamily: font.bodyBold, fontSize: 18, lineHeight: 22, color: color.text }}>{text}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={fold.folded ? 'Show the camera card' : 'Hide the camera card'}
          accessibilityState={{ expanded: !fold.folded }} onPress={fold.toggle}
          style={{ width: touch, height: touch, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={fold.folded ? 'chevron-up' : 'chevron-down'} size={22} color={color.text} />
        </Pressable>
      </View>
      {!fold.folded && children && (
        <ScrollView style={{ flexShrink: 1, flexGrow: 0 }} contentContainerStyle={{ gap: space.xs }} showsVerticalScrollIndicator={Platform.OS !== 'web'}>
          {children}
        </ScrollView>
      )}
      {(!fold.folded || footerWhenFolded) && footer}
    </View>
  );
}

/** The card's button: one line, 48 high, so it always fits. */
export function CardButton({ label, a11yLabel, hint, onPress, quiet = false }: {
  label: string; a11yLabel?: string; hint?: string;
  /** undefined = disabled. */
  onPress?: () => void;
  quiet?: boolean;
}) {
  const on = !!onPress;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11yLabel ?? label} accessibilityHint={hint} accessibilityState={{ disabled: !on }}
      disabled={!on} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm,
        backgroundColor: quiet ? 'transparent' : on ? color.accentFill : color.track, borderWidth: quiet ? 1 : 0, borderColor: glass.border, opacity: pressed ? 0.85 : 1 })}>
      <Text maxFontSizeMultiplier={MAX_FONT} numberOfLines={1} adjustsFontSizeToFit
        style={{ fontFamily: font.bodyBold, fontSize: 15, color: quiet ? color.text : on ? color.onAccent : color.muted }}>{label}</Text>
    </Pressable>
  );
}
