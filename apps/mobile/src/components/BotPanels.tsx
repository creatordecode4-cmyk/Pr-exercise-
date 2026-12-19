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

/**
 * Race HUD, top of the screen: You vs BOT as two bars, and who leads. The bot's score comes from its fixed schedule,
 * never from your count. Bars are scaled to the leader, so the bot's target stays hidden.
 */
export function RaceBars({ m, elapsed, you }: { m: BotMatch; elapsed: number; you: number }) {
  const hold = m.exerciseId === 'plank';
  const bot = botScoreAt(m.schedule, elapsed);
  const top = Math.max(you, bot, 1);
  const show = (v: number) => (hold ? formatSeconds(v) : String(v));
  const lead = botLeadText(you, bot);
  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`You ${show(you)}, ${m.name} BOT ${show(bot)}. ${lead}.`}
      style={{ gap: 4, padding: 8, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.6)' }}>
      <Bar label="You" value={show(you)} share={you / top} fill={color.accentFill} />
      <Bar label={m.name} value={show(bot)} share={bot / top} fill={color.blueFill} bot />
      <Text style={[type.small, { fontFamily: font.bodyBold, color: color.camText, textAlign: 'center' }]}>{lead}</Text>
    </View>
  );
}

function Bar({ label, value, share, fill, bot }: { label: string; value: string; share: number; fill: string; bot?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 128, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text numberOfLines={1} style={[type.small, { fontFamily: font.bodyBold, color: color.camText, flexShrink: 1 }]}>{label}</Text>
        {bot && <BotBadge />}
      </View>
      <View style={{ flex: 1, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
        <View style={{ width: `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`, height: '100%', borderRadius: 6, backgroundColor: fill }} />
      </View>
      <Text style={[type.small, { fontFamily: font.bodyBold, color: color.camText, minWidth: 36, textAlign: 'right' }]}>{value}</Text>
    </View>
  );
}
