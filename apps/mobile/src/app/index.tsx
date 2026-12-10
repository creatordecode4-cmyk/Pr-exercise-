import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BRAND } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { Button } from '../components/Button';
import { Chip } from '../components/Chip';
import { RankEmblem } from '../components/RankEmblem';
import { color, font, radius, space, type } from '../theme';

export default function Welcome() {
  return (
    <Screen nav={false}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} accessibilityLabel={BRAND.name}>
        <View style={{ backgroundColor: color.accent, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
          <Text style={{ fontFamily: font.headingBlack, fontSize: 14, color: color.onAccent }}>{BRAND.badge}</Text>
        </View>
        <Text style={{ fontFamily: font.heading, fontSize: 16, letterSpacing: 2, color: color.text }}>
          {BRAND.name.toUpperCase()}
        </Text>
      </View>

      <View style={{ height: 300, alignItems: 'center', justifyContent: 'center' }}>
        <RankEmblem size={180} />
        <Chip label="Form 94%" icon={<Ionicons name="shield-checkmark-outline" size={14} color={color.mint} />} style={{ position: 'absolute', top: 40, left: 0 }} />
        <Chip label="+120 XP" icon={<Ionicons name="flash-outline" size={14} color={color.accent} />} style={{ position: 'absolute', top: 10, right: 0 }} />
        <Chip label="12-day streak" icon={<Ionicons name="flame-outline" size={14} color={color.red} />} style={{ position: 'absolute', bottom: 30, left: 10 }} />
      </View>

      <View style={{ flex: 1 }} />
      <View style={{ gap: space.sm }}>
        <Heading size="h1" text="Zero se Hero." highlight="Hero" />
        <Heading size="h1" text="Rank by rank." style={{ color: color.accent }} />
        <Text style={[type.body, { color: color.muted }]}>
          An AI referee counts every clean rep. Battle friends 1v1. Scan any plate, from dal to dumplings.
        </Text>
      </View>
      <Button
        label="Start my transformation"
        icon={<Ionicons name="arrow-forward-outline" size={18} color={color.onAccent} />}
        onPress={() => router.replace('/home')}
        style={{ borderRadius: radius.md }}
      />
    </Screen>
  );
}
