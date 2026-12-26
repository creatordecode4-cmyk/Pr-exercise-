// Ranked match camera check pieces: the recommended phone spot (PR #35 spot card) and the explicit
// "approximate count" escape, which the server turns into a review flag (no XP until cleared).
import { Text, View } from 'react-native';
import { APPROXIMATE_MATCH_NOTE, FRONT_PUSHUP_SPOT, MATCH_CAMERA_COPY, matchSpot } from '@pr/core';
import { Button } from './Button';
import { font, type } from '../theme';

/** Match camera check: where to put the phone (PR #35 spot card) and what leaves the phone. */
export function MatchSpot({ id, copy = MATCH_CAMERA_COPY, front }: { id: string; copy?: string; front?: boolean }) {
  const spot = front ? FRONT_PUSHUP_SPOT : matchSpot(id);
  return (
    <View style={{ gap: 2 }} accessible accessibilityLabel={`${spot.title}${spot.beta ? ', Beta' : ''}. ${spot.lines.join(' ')}`}>
      <Text style={[type.body, { fontFamily: font.bodyBold }]}>{spot.title}{spot.beta ? '  · Beta' : ''}</Text>
      {spot.lines.map((l) => <Text key={l} style={type.small}>• {l}</Text>)}
      <Text style={type.small}>{copy}</Text>
    </View>
  );
}

/** Match only, while the camera check fails: start anyway with an approximate count (flagged for review, no XP until cleared). */
export function ApproximateButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <Button label="Continue with approximate count" variant="secondary" onPress={disabled ? undefined : onPress} />
      <Text style={type.small}>{APPROXIMATE_MATCH_NOTE}</Text>
    </View>
  );
}

