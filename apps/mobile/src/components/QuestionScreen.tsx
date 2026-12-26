// One question on one screen: progress bar, Back, options or a number field, one button. Used by the details wizard
// (onboarding, Edit my details) and the check-in.
import { useEffect, type ReactNode } from 'react';
import { BackHandler, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from './Screen';
import { Heading } from './Heading';
import { Field } from './Field';
import { Button } from './Button';
import { ProgressBar } from './ProgressBar';
import { color, font, glass, radius, space, touch, type } from '../theme';

export type Choice = { label: string; on: boolean; pick: () => void };
export type NumberInput = { label: string; value: string; decimal: boolean; onChange: (v: string) => void };

export function QuestionScreen({ step, total, title, highlight, intro, note, choices, input, error, warning, busy, nextLabel, onNext, onBack, children }: {
  /** 0 = the first question. */
  step: number; total: number;
  title: string; highlight: string;
  intro?: string; note?: string;
  /** Options, or a number field. */
  choices?: Choice[]; input?: NumberInput;
  error: string | null;
  /** Advice about the picked answer; it does not block Next. */
  warning?: string | null;
  busy: boolean;
  nextLabel: string;
  onNext: () => void;
  /** Left out = no way back from here. */
  onBack?: () => void;
  /** Under the button. */
  children?: ReactNode;
}) {
  // Android's back button: the previous question, not out of the form.
  useEffect(() => {
    if (step === 0 || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!busy) onBack?.(); return true; });
    return () => sub.remove();
  }, [step, busy, onBack]);

  return (
    <Screen nav={false}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: touch }}>
        {onBack && (
          <Pressable onPress={() => !busy && onBack()} accessibilityRole="button" accessibilityLabel="Back"
            style={{ minWidth: touch, minHeight: touch, justifyContent: 'center' }}>
            <Ionicons name="chevron-back" size={24} color={color.text} />
          </Pressable>
        )}
        <Text style={type.label} accessibilityLiveRegion="polite">Question {step + 1} of {total}</Text>
      </View>
      <ProgressBar value={step + 1} max={total} label={`Question ${step + 1} of ${total}`} />
      {intro && <Text style={[type.body, { color: color.muted }]}>{intro}</Text>}
      <Heading size="h1" text={title} highlight={highlight} />
      {note && <Text style={type.small}>{note}</Text>}

      {choices ? (
        <View style={{ gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={title}>
          {choices.map((o) => (
            <Pressable key={o.label} accessibilityRole="radio" accessibilityState={{ checked: o.on }} aria-checked={o.on} accessibilityLabel={o.label}
              onPress={o.pick}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch + 12,
                paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1.5,
                borderColor: o.on ? color.accent : glass.border, backgroundColor: pressed ? color.track : glass.fill })}>
              <Ionicons name={o.on ? 'radio-button-on' : 'radio-button-off'} size={22} color={o.on ? color.accent : color.muted} />
              <Text style={[type.body, { flex: 1, fontFamily: o.on ? font.bodyBold : font.body }]}>{o.label}</Text>
            </Pressable>
          ))}
          {error && <Text accessibilityLiveRegion="assertive" style={[type.body, { color: color.red }]}>{error}</Text>}
        </View>
      ) : input ? (
        <Field key={input.label} label={input.label} value={input.value} error={error ?? undefined} autoFocus onChangeText={input.onChange}
          keyboardType={input.decimal ? 'decimal-pad' : 'number-pad'} inputMode={input.decimal ? 'decimal' : 'numeric'} onSubmitEditing={onNext} />
      ) : null}
      {warning && <Text accessibilityLiveRegion="polite" style={[type.body, { color: color.accent }]}>{warning}</Text>}

      <Button label={nextLabel} onPress={onNext} />
      {children}
    </Screen>
  );
}
