// Live battle UI pieces for the referee screen: lobby (setup + Ready), the synced 3-2-1, and the opponent's live counter.
import { SafetyNote } from './SafetyNote';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { previewLeader, previewScore, toWire, type referee, type Link } from '@pr/core';
import type { useLiveBattle } from '../lib/live';
import { Button } from './Button';
import { ApproximateButton } from './MatchCheck';
import type { ReactNode } from 'react';
import { color, font, glass, radius, space, type } from '../theme';

type Lv = ReturnType<typeof useLiveBattle>;

function linkText(l: Link, friend: string) {
  if (l.state === 'connected') return { text: `${friend} is connected`, tone: color.mint };
  if (l.state === 'waiting') return { text: `${friend} hasn't opened the battle yet`, tone: color.muted };
  if (l.state === 'reconnecting') return { text: `${friend} disconnected. Waiting ${l.secondsLeft} s for them to come back…`, tone: color.accent };
  return { text: `${friend} left`, tone: color.red };
}

export function LiveLobby({ lv, me, checks, setupOk, stage, error, onReady, onApproximate, spot, camera }: {
  lv: Lv; me: string; checks: referee.SetupCheck[] | null; setupOk: boolean; stage: string; error: string | null; onReady: () => void;
  /** Ready without a passed camera check: approximate count, flagged for review (no XP until cleared). */
  onApproximate: () => void;
  /** The match camera check card (phone spot). */
  spot: ReactNode;
  camera: string;
}) {
  const b = lv.battle as (Lv['battle'] & { ready_challenger?: boolean; ready_opponent?: boolean }) | null;
  const link = linkText(lv.link, lv.friend);
  const noLive = lv.rt === 'failed' || lv.offset === null;
  const mineReady = b ? (b.challenger_id === me ? b.ready_challenger : b.ready_opponent) || stage === 'ready' : false;
  const theirReady = b ? (b.challenger_id === me ? b.ready_opponent : b.ready_challenger) : false;
  const open = b && ['pending', 'accepted', 'live'].includes(b.status) && Date.parse(b.expires_at) > Date.now();

  const convert = async () => {
    try { await lv.convert(); router.replace('/battle'); } catch { lv.refresh(); }
  };

  return (
    <View style={[panel, { bottom: space.md }]}>
      <Text style={type.label}>Live battle{b ? ` · ${b.duration_s} s` : ''}</Text>
      <SafetyNote />
      {!b ? <Text style={type.small}>{lv.error ? `Could not load the battle: ${lv.error}` : 'Loading…'}</Text>
        : !open ? (
          <>
            <Text style={type.body}>This live battle is no longer open.</Text>
            <Button label="Back to battles" variant="secondary" onPress={() => router.replace('/battle')} />
          </>
        ) : noLive && b.status !== 'live' ? (
          <>
            <Text style={type.body}>{lv.offset === null ? "Couldn't sync the clock with the server." : "The live connection isn't available right now."}</Text>
            <Text style={type.small}>Switch to a normal battle instead: {b.challenger_id === me ? 'you play first' : `${lv.friend} plays first`}, the other answers within 48 h, and the server judges as usual.</Text>
            <Button label="Switch to a normal battle" onPress={convert} />
          </>
        ) : (
          <>
            <Text style={[type.small, { color: link.tone }]} accessibilityLiveRegion="polite">● {link.text}</Text>
            {b.status === 'pending' && <Text style={type.body}>Waiting for {lv.friend} to accept…</Text>}
            {b.status !== 'pending' && (
              <Text style={type.body} accessibilityLiveRegion="polite">
                You: {mineReady ? 'ready' : 'not ready'} · {lv.friend}: {theirReady || b.status === 'live' ? 'ready' : 'not ready'}
              </Text>
            )}
            {spot ?? <Text style={type.small}>{camera}</Text>}
            {(checks ?? []).filter((c) => !c.ok).map((c) => (
              <Text key={c.id} style={[type.small, { color: color.red }]}>✕ {c.label}: {c.fix}</Text>
            ))}
            {checks === null && <Text style={type.small}>Starting the camera…</Text>}
            {error && <Text style={[type.small, { color: color.red }]} accessibilityLiveRegion="polite">{error}</Text>}
            {stage === 'ready'
              ? <Text style={[type.body, { fontFamily: font.bodyBold }]}>You're ready. {b.status === 'live' ? 'Starting…' : `Waiting for ${lv.friend}…`}</Text>
              : <Button label={stage === 'starting' ? 'Getting ready…' : setupOk ? 'Ready' : 'Fix the checks above'}
                  onPress={setupOk && b.status === 'accepted' && stage === 'setup' && lv.offset !== undefined ? onReady : undefined} />}
            {stage === 'setup' && !setupOk && checks !== null && b.status === 'accepted' && lv.offset !== undefined && (
              <ApproximateButton onPress={onApproximate} />
            )}
            {b.status === 'pending' && b.challenger_id === me && <Button label="Switch to a normal battle" variant="secondary" onPress={convert} />}
            <Text style={type.small}>Only rep results go to your friend's phone and the server. No video.</Text>
          </>
        )}
    </View>
  );
}

export function LiveCountdown({ n }: { n: 3 | 2 | 1 | null }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
      <Text accessibilityLiveRegion="assertive" accessibilityLabel={n === null ? 'Get ready' : String(n)}
        style={[type.number, { fontSize: n === null ? 48 : 140, color: color.accent, textShadowColor: '#000', textShadowRadius: 12 }]}>
        {n === null ? 'Get ready' : n}
      </Text>
    </View>
  );
}

/** The other player's counter, from their rep events on the channel. A preview; the server's count decides. */
export function LiveOpponent({ lv, mine }: { lv: Lv; me: string; mine: referee.Live | null }) {
  const them = previewScore(lv.peerReps);
  const leader = mine ? compare(mine, lv.peerReps) : 'tied';
  const link = linkText(lv.link, lv.friend);
  return (
    <View style={{ gap: 2 }} accessible accessibilityLabel={`${lv.friend}: ${them.valid} valid reps. ${link.text}. Preview, the server decides.`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={[type.body, { fontFamily: font.bodyBold, color: color.blue }]}>{lv.friend}: {them.valid} valid{them.formPct === null ? '' : ` · ${them.formPct}%`}</Text>
        <Text style={type.small}>{leader === 'you' ? 'You lead' : leader === 'them' ? `${lv.friend} leads` : 'Level'} (preview)</Text>
      </View>
      {lv.link.state !== 'connected' && (
        <Text style={[type.small, { color: link.tone }]} accessibilityLiveRegion="polite">
          {lv.link.state === 'left' ? `${lv.friend} left. Finish your set: you lose no XP.` : link.text}
        </Text>
      )}
    </View>
  );
}

function compare(mine: referee.Live, theirs: ReturnType<typeof useLiveBattle>['peerReps']) {
  // Your side from the live counter: valid count + form; built as wire reps so both sides use one rule.
  const fake = Array.from({ length: mine.valid }, (_, i) => toWire({ rep_no: i + 1, valid: true, form_score: (mine.formPct ?? 0) / 100 }));
  return previewLeader(fake, theirs);
}

const panel = {
  position: 'absolute' as const, left: space.md, right: space.md,
  backgroundColor: 'rgba(7,11,22,0.86)', borderColor: glass.border, borderWidth: 1, borderRadius: radius.lg,
  padding: space.lg, gap: space.md,
};
