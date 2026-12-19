// Practice bot UI pieces. The BOT badge is ALWAYS shown next to the bot's name (lobby, in-match, result):
// a bot is never presented as a real person.
import { Text, View } from 'react-native';
import { BOT_LABEL, BOT_PRACTICE_NOTE, botLeadText, botScoreAt, formatSeconds } from '@pr/core';
import { Avatar } from './Avatar';
import { color, font, type } from '../theme';
import type { BotMatch } from '../lib/arena';

export function BotBadge() {
  return (
    <View accessibilityLabel="bot, not a real person" style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6,
      backgroundColor: color.blueFill /* white text 6.1:1 */ }}>
      <Text style={{ fontFamily: font.bodyBold, fontSize: 11, letterSpacing: 1, color: color.onFill }}>{BOT_LABEL}</Text>
    </View>
  );
}

/** "Bot_Name [BOT]" on one line. */
export function BotName({ name, big }: { name: string; big?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }} accessible accessibilityLabel={`${name}, BOT`}>
      <Text style={[big ? type.h3 : type.body, { fontFamily: font.bodyBold, flexShrink: 1 }]} numberOfLines={1}>{name}</Text>
      <BotBadge />
    </View>
  );
}

/** Lobby (camera check screen): who you play. The bot's target stays hidden. */
export function BotLobby({ m }: { m: BotMatch }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={[type.body, { fontFamily: font.bodyBold }]}>You</Text>
        <Text style={type.body}>vs</Text>
        <Avatar name={m.name} size={36} ring="blue" />
        <BotName name={m.name} />
      </View>
      <Text style={type.small}>{BOT_PRACTICE_NOTE}</Text>
    </View>
  );
}

/** In-match line: the bot's score at this moment, from its fixed schedule (never from your count). */
export function BotOpponent({ m, elapsed, you }: { m: BotMatch; elapsed: number; you: number }) {
  const hold = m.exerciseId === 'plank';
  const bot = botScoreAt(m.schedule, elapsed);
  const shown = hold ? formatSeconds(bot) : `${bot} valid`;
  // The name is already on this line: "BOT leads", not the name a second time.
  const lead = botLeadText(you, bot);
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
      accessible accessibilityLabel={`${m.name}, BOT: ${shown}. ${lead}.`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
        <BotName name={m.name} />
        <Text style={[type.body, { fontFamily: font.bodyBold, color: color.blue }]}>{shown}</Text>
      </View>
      <Text style={type.small}>{lead}</Text>
    </View>
  );
}
