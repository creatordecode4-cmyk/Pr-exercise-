// A load or save that failed: plain words (offline is spelled out) and, when it can be retried, a button.
import { Text, View } from 'react-native';
import { friendlyError } from '@pr/core';
import { Button } from './Button';
import { color, space, type } from '../theme';

export function ErrorNote({ what, error, onRetry }: { what: string; error: unknown; onRetry?: () => void }) {
  return (
    <View style={{ gap: space.sm }} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={[type.body, { color: color.red }]}>Could not {what}. {friendlyError(error)}</Text>
      {onRetry && <Button label="Try again" variant="secondary" onPress={onRetry} />}
    </View>
  );
}
