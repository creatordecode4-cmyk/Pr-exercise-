// Full-screen camera failure: covers the setup sheet and every overlay, so the error is never hidden.
// The whole report is selectable; "Copy or share" hands it to the phone's share menu (Copy is in it).
import { useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from './Button';
import { color, glass, radius, space, type } from '../theme';

export function CameraError({ report, onRetry, onBack }: { report: string; onRetry: () => void; onBack: () => void }) {
  const [shareNote, setShareNote] = useState<string | null>(null);

  const share = async () => {
    try {
      await Share.share({ message: report });
      setShareNote(null);
    } catch (e) {
      setShareNote(`Could not open the share menu (${String(e)}). Press and hold the text above to copy it.`);
    }
  };

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 100, elevation: 100, backgroundColor: color.bg, padding: space.lg, gap: space.md }]}
      accessibilityViewIsModal>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ionicons name="warning-outline" size={24} color={color.red} />
        <Text style={[type.h3, { flex: 1 }]} accessibilityRole="header">The camera could not start</Text>
      </View>
      <Text style={type.body}>
        The match can't count reps without it. We tried once more on safer settings. Try again, or send us this error so we can fix it.
      </Text>
      <ScrollView style={{ flex: 1, borderRadius: radius.md, borderWidth: glass.borderWidth, borderColor: glass.border, backgroundColor: glass.fill }}
        contentContainerStyle={{ padding: space.md }}>
        <Text selectable style={[type.small, { color: color.text }]} accessibilityLabel={`Error details: ${report}`}>
          {report}
        </Text>
      </ScrollView>
      <Text style={type.small}>Press and hold the text to select it, or use the button to copy or share it.</Text>
      {shareNote && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{shareNote}</Text>}
      <Button label="Copy or share error" icon={<Ionicons name="copy-outline" size={18} color={color.text} />} variant="secondary" onPress={() => void share()} />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button style={{ flex: 1 }} label="Back" variant="secondary" onPress={onBack} />
        <Button style={{ flex: 1 }} label="Try again" onPress={onRetry} />
      </View>
    </View>
  );
}
