// Practice match result vs a BOT. Computed on the phone: nothing was uploaded, no XP, no rank change.
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { BOT_RESULT_LINE, TAP_PRACTICE_LABEL, botOutcome, formatSeconds } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { BotName } from '../components/BotPanels';
import { WhyCard } from '../components/WhyCard';
import { WrongCountButton } from '../components/WrongCountButton';
import { countReportFor } from '../lib/countReport';
import { getBotResult } from '../lib/arena';
import { exerciseName } from '../lib/journey';
import { color, space, type } from '../theme';

export default function ArenaResult() {
  const r = getBotResult();
  if (!r) {
    return (
      <Screen>
        <Heading text="Practice match" highlight="Practice" />
        <Text style={type.body}>No practice match to show. Start one from the Arena.</Text>
        <Button label="Back to the Arena" onPress={() => router.replace('/battle')} />
      </Screen>
    );
  }
  const { match: m, you, bot, tap } = r;
  const hold = m.exerciseId === 'plank';
  const show = (n: number) => (hold ? formatSeconds(n) : String(n));
  const unit = hold ? 'held' : tap ? 'tapped reps' : 'valid reps';
  const outcome = botOutcome(you, bot);
  const title = outcome === 'won' ? 'You won' : outcome === 'lost' ? 'You lost' : 'Draw';
  return (
    <Screen>
      <Heading text={title} highlight={outcome === 'won' ? 'won' : outcome === 'lost' ? 'lost' : 'Draw'} />
      <Text style={[type.body, { color: color.battle }]} accessibilityRole="text">{tap ? TAP_PRACTICE_LABEL : BOT_RESULT_LINE}</Text>
      <Text style={type.small}>{exerciseName(m.exerciseId)} · {m.seconds} s</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <GlassCard style={{ flex: 1, alignItems: 'center', gap: space.xs }} accessible accessibilityLabel={`You: ${show(you)} ${unit}`}>
          <Avatar name="You" ring="accent" />
          <Text style={type.h3}>You</Text>
          <Text style={[type.number, { color: color.battle }]}>{show(you)}</Text>
          <Text style={type.small}>{unit}</Text>
        </GlassCard>
        <GlassCard tone="blue" style={{ flex: 1, alignItems: 'center', gap: space.xs }}>
          <Avatar name={m.name} ring="blue" />
          <BotName name={m.name} big />
          <Text style={[type.number, { color: color.blue }]} accessibilityLabel={`${m.name}, BOT: ${show(bot)} ${unit}`}>{show(bot)}</Text>
          <Text style={type.small}>{unit}</Text>
        </GlassCard>
      </View>
      {!tap && <WhyCard why={r.why} />}
      {!tap && <WrongCountButton report={countReportFor('bot')} />}
      <Text style={type.small}>
        {tap ? 'Your count comes from your own taps, without the camera.' : 'Your count comes from the camera referee.'} The bot is a practice opponent on this phone, not a real person.
      </Text>
      <Button label="Play again" onPress={() => router.replace('/battle')} />
      <Button label="Home" variant="secondary" onPress={() => router.replace('/home')} />
    </Screen>
  );
}
