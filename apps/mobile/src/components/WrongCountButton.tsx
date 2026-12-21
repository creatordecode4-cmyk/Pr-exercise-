// "Wrong count?" on the result screens: opens the phone's normal share sheet with a small text report (no video, no
// pictures, no name or account). The user chooses where it goes; nothing is sent by the app.
import { useState } from 'react';
import { Pressable, Share, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { color, space, touch, type } from '../theme';

export function WrongCountButton({ report }: { report: string | null }) {
  const [note, setNote] = useState<string | null>(null);
  if (!report) return null;
  const open = async () => {
    setNote(null);
    try {
      await Share.share({ message: report, title: 'Wrong count report' });
    } catch (e) {
      setNote(`Could not open the share menu: ${e instanceof Error ? e.message : String(e)}. Nothing was sent.`);
    }
  };
  return (
    <View style={{ gap: space.xs }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Wrong count? Share a report"
        accessibilityHint="Opens your share menu with the rep results. Nothing is sent unless you choose where."
        onPress={open} style={{ minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ionicons name="flag-outline" size={18} color={color.blue} />
        <Text style={[type.body, { color: color.blue }]}>Wrong count? Share a report</Text>
      </Pressable>
      <Text style={type.small}>Rep results, phone model and app version only: no video, no name. You choose where it goes.</Text>
      {note && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{note}</Text>}
    </View>
  );
}
