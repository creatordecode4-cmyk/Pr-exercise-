// Battle Result. Everything here comes from the server's verdict; the app only displays it.
import { useCallback, useEffect, useState } from 'react';
import { Share, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BRAND, battleState, opponentOf, referee, stateText, timeLeft, type BattleRow, isMatchExercise } from '@pr/core';
import { Screen } from '../../components/Screen';
import { Heading } from '../../components/Heading';
import { GlassCard } from '../../components/GlassCard';
import { WhyCard } from '../../components/WhyCard';
import { WrongCountButton } from '../../components/WrongCountButton';
import { countReportFor } from '../../lib/countReport';
import { Button } from '../../components/Button';
import { Avatar } from '../../components/Avatar';
import { useAuth } from '../../lib/auth';
import { exerciseName } from '../../lib/journey';
import { name, refereePath, sendChallenge, type Card } from '../../lib/battles';
import { getLastSet, retry, type Upload } from '../../lib/sets';
import { supabase } from '../../lib/supabase';
import { color, font, space, type } from '../../theme';

type Result = { user_id: string; valid_reps: number; form_score: number | null; depth: number | null; xp_awarded: number; xp_due: number };
type Data = {
  b: BattleRow & { challenger_session: string | null; opponent_session: string | null };
  results: Result[];
  cards: Record<string, Card>;
  reps: referee.RepEvent[];
};

async function load(id: string, me: string): Promise<Data> {
  if (!supabase) throw new Error('Backend not configured');
  const b = await supabase.from('battles').select('*').eq('id', id).single();
  if (b.error) throw new Error(b.error.message);
  const row = b.data as Data['b'];
  const mine = me === row.challenger_id ? row.challenger_session : row.opponent_session;
  const [r, c, reps] = await Promise.all([
    supabase.from('battle_results').select('user_id, valid_reps, form_score, depth, xp_awarded, xp_due').eq('battle_id', id),
    supabase.from('profile_cards').select('id, display_name, avatar_url, online').in('id', [row.challenger_id, row.opponent_id]),
    mine ? supabase.from('rep_events').select('rep_no, valid, reason, form_score, angles').eq('session_id', mine).order('rep_no')
      : Promise.resolve({ data: [], error: null }),
  ]);
  for (const x of [r, c, reps]) if (x.error) throw new Error(x.error.message);
  return {
    b: row,
    results: r.data as Result[],
    cards: Object.fromEntries((c.data as Card[]).map((x) => [x.id, x])),
    reps: reps.data as referee.RepEvent[],
  };
}

export default function BattleResult() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!me || !id) return;
    try {
      const d = await load(id, me);
      setData(d);
      setError(null);
      // Your set from this phone that didn't reach the server yet (it is saved locally).
      const mySession = me === d.b.challenger_id ? d.b.challenger_session : d.b.opponent_session;
      const last = getLastSet();
      setUpload(last && last.sessionId === mySession ? last.upload : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [id, me]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  // Live battle still being judged: ask the server every few seconds (it waits for the other set, up to 60 s after the end).
  const liveOpen = data?.b.status === 'live';
  useEffect(() => {
    if (!liveOpen || !supabase || !id) return;
    const t = setInterval(() => { supabase!.rpc('settle_live_battle', { p_battle: id }).then(() => reload(), () => undefined); }, 5000);
    return () => clearInterval(t);
  }, [liveOpen, id, reload]);

  if (!me) return null;
  if (!data) {
    return (
      <Screen nav={false}>
        <Text style={error ? [type.body, { color: color.red }] : type.body}>{error ? `Could not load the battle: ${error}` : 'Loading battle…'}</Text>
        {error && <Button label="Try again" onPress={reload} />}
        <Button label="Back to battles" variant="secondary" onPress={() => router.replace('/battle')} />
      </Screen>
    );
  }

  const { b, results, cards } = data;
  const them = opponentOf(b, me);
  const friend = name(cards[them]);
  const s = battleState(b, me, Date.now());
  const mine = results.find((r) => r.user_id === me);
  const theirs = results.find((r) => r.user_id === them);
  const summary = referee.summarize({ reps: data.reps, flags: { out_of_frame: 0, low_confidence: 0, pose_jump: 0, identical_timing: false }, warning: null });
  const finished = ['won', 'lost', 'draw', 'review', 'expired', 'declined', 'opponent_left', 'you_left'].includes(s);
  const ex = exerciseName(b.exercise_id);

  const again = async () => {
    setBusy(true);
    const u = await retry(upload?.state === 'pending' ? getLastSet()?.sessionId : undefined);
    setUpload(u);
    setBusy(false);
    reload();
  };
  const rematch = async () => {
    setBusy(true);
    try {
      const nid = await sendChallenge(them, b.exercise_id, b.duration_s);
      router.replace(refereePath({ id: nid, exercise_id: b.exercise_id, duration_s: b.duration_s, mode: 'async' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const share = () => Share.share({
    message: s === 'won' ? `I beat ${friend} at ${ex} (${mine?.valid_reps}–${theirs?.valid_reps} valid reps) on ${BRAND.name}. Referee-checked.`
      : `${ex} battle with ${friend} on ${BRAND.name}: ${stateText(s, friend)}.`,
  });

  return (
    <Screen nav={false}>
      <Text style={type.label}>{ex} · {b.duration_s} s</Text>
      <Heading text={stateText(s, friend)} highlight={s === 'won' ? 'won' : s === 'review' ? 'review' : ''} />
      {s === 'live' && <Text style={type.small} accessibilityLiveRegion="polite">Waiting for {friend}'s set to reach the server. It judges when both are in (or marks a player who left after 60 s).</Text>}
      {s === 'opponent_left' && <Text style={type.small}>{friend} left before finishing. No winner and no XP lost. Your reps are below.</Text>}
      {s === 'you_left' && <Text style={type.small}>Your set didn't reach the server in time, so the battle ended without a winner. No XP was lost.</Text>}
      {s === 'waiting' && <Text style={type.small}>{friend} has {timeLeft(b, Date.now())} to answer. The server judges when both sets are in.</Text>}
      {error && <Text style={[type.small, { color: color.red }]}>{error}</Text>}

      {upload?.state === 'pending' && (
        <GlassCard style={{ gap: space.xs }}>
          <Text style={[type.body, { color: color.red }]}>Your set is not uploaded yet. It is saved on this phone.</Text>
          <Text style={type.small}>{upload.error}</Text>
          <Button label={busy ? 'Uploading…' : 'Retry upload'} variant="secondary" onPress={busy ? undefined : again} />
        </GlassCard>
      )}

      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Side label="You" avatar={name(cards[me])} r={mine} ring="accent" winner={b.winner_id === me && s !== 'review'} review={s === 'review'} />
        <Side label={friend} avatar={friend} r={theirs} ring="blue" winner={b.winner_id === them && s !== 'review'} review={s === 'review'} />
      </View>

      {s === 'review' && (
        <GlassCard tone="battle" style={{ gap: space.xs }}>
          <Text style={type.label}>Flagged for review</Text>
          <Text style={type.small}>A set looked unusual, so XP waits until someone checks it. Nobody is accused of anything.</Text>
          {b.review.map((x, i) => (
            <Text key={i} style={type.body}>• {x.user_id === me ? 'Your set' : `${friend}'s set`}: {x.reason}</Text>
          ))}
        </GlassCard>
      )}

      {b.exercise_id !== 'plank' && <WhyCard why={referee.whyBreakdown(data.reps)} />}
      <WrongCountButton report={countReportFor(`battle:${b.id}`)} />

      {summary.flagged.length > 0 && <Text style={type.label}>Your reps not counted</Text>}
      {summary.flagged.map((f) => (
        <GlassCard key={f.rep} style={{ flexDirection: 'row', gap: space.md }} accessible accessibilityLabel={`Rep ${f.rep}: ${f.what}. Fix: ${f.fix ?? ''}`}>
          <Ionicons name="close-circle" size={20} color={color.red} />
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { fontFamily: font.bodyBold }]}>Rep {f.rep} · {f.what}</Text>
            {f.fix && <Text style={type.small}>Fix: {f.fix}</Text>}
          </View>
        </GlassCard>
      ))}

      {data.reps.length > 0 && (
        <GlassCard style={{ gap: space.xs }}>
          <Text style={type.label}>Referee notes</Text>
          {summary.tips.length === 0 && summary.flagged.length === 0 && <Text style={type.body}>Clean set. Every rep counted with good form.</Text>}
          {summary.tips.slice(0, 5).map((t) => <Text key={t.rep} style={type.small}>Rep {t.rep}: {t.tip}</Text>)}
          <Text style={type.small}>Only rep results were uploaded. No video ever leaves your phone.</Text>
        </GlassCard>
      )}

      <View style={{ flex: 1 }} />
      {finished && isMatchExercise(b.exercise_id) && <Button label={busy ? 'Sending…' : `Rematch ${friend}`} onPress={busy ? undefined : rematch}
        icon={<Ionicons name="refresh" size={18} color={color.onAccent} />} />}
      {finished && <Button label="Share" variant="secondary" onPress={share} icon={<Ionicons name="share-outline" size={18} color={color.text} />} />}
      <Button label="Back to battles" variant="secondary" onPress={() => router.replace('/battle')} />
    </Screen>
  );
}

function Side({ label, avatar, r, ring, winner, review }: { label: string; avatar: string; r?: Result; ring: 'accent' | 'blue'; winner: boolean; review: boolean }) {
  const xp = !r ? '—' : r.xp_awarded > 0 ? `+${r.xp_awarded} XP` : review && r.xp_due > 0 ? 'XP after review' : '+0 XP';
  const pct = r?.form_score == null ? '—' : `${Math.round(r.form_score * 100)}%`;
  const depth = r?.depth == null ? '—' : `${Math.round(r.depth)}°`;
  return (
    <GlassCard style={{ flex: 1, alignItems: 'center', gap: space.xs, borderWidth: winner || ring === 'blue' ? 1.5 : 0, borderColor: winner ? color.battle : ring === 'blue' ? color.blueLine : undefined }}
      accessible accessibilityLabel={`${label}${winner ? ', winner' : ''}: ${r ? r.valid_reps : 'not played yet'} valid reps, form ${pct}, depth ${depth}, ${xp}`}>
      <Avatar name={avatar} ring={ring} />
      <Text style={type.h3} numberOfLines={1}>{label}</Text>
      {winner && <Text style={[type.label, { color: color.battle }]}>Winner</Text>}
      <Text style={[type.number, { fontSize: 44, color: ring === 'blue' ? color.blue : color.battle }]}>{r ? r.valid_reps : '—'}</Text>
      <Text style={type.label}>Valid reps</Text>
      <Text style={type.small}>Form {pct} · Depth {depth}</Text>
      <Text style={[type.body, { fontFamily: font.bodyBold, color: r && r.xp_awarded > 0 ? color.mint : color.muted }]}>{xp}</Text>
    </GlassCard>
  );
}
