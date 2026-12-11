// Privacy policy. Same text as the web page the store listings link to (apps/web/app/privacy).
import { Text } from 'react-native';
import { router } from 'expo-router';
import { PRIVACY_POLICY, PRIVACY_UPDATED } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { Button } from '../components/Button';
import { space, type } from '../theme';

export default function Privacy() {
  return (
    <Screen nav={false}>
      <Heading size="h1" text="Privacy policy" highlight="Privacy" />
      <Text style={type.small}>Last updated {PRIVACY_UPDATED}</Text>
      {PRIVACY_POLICY.map((s) => (
        <Text key={s.heading} style={{ gap: space.xs }}>
          <Text style={type.h3} accessibilityRole="header">{s.heading}{'\n'}</Text>
          <Text style={type.body}>{s.body}</Text>
        </Text>
      ))}
      <Button variant="secondary" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </Screen>
  );
}
