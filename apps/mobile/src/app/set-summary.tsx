import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { formatSeconds, referee } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { WhyCard } from '../components/WhyCard';
import { WrongCountButton } from '../components/WrongCountButton';
import { countReportFor } from '../lib/countReport';
import { getLastSet, retry, setLastSet, type Upload } from '../lib/sets';
import { color, font, space, type } from '../theme';

export default function SetSummary() {
  const last = getLastSet();
  const [upload, setUpload] = useState<Upload | null>(last?.upload ?? null);
  const [busy, setBusy] = useState(false);

  if (!last) {
    return (
      <Screen nav={false}>
        <Text style={type.body}>No set to show.</Text>
        <Button label="Home" onPress={() => router.replace('/home')} />
      </Screen>
    );
  }

  const s = referee.summarize(last.result);
  const hold = last.kind === 'hold';
  const again = async () => {
    setBusy(true);
    const u = await retry(last.sessionId);
    setLastSet({ ...last, upload: u });
    setUpload(u);
    setBusy(false);
  };

  return (
    <Screen nav={false}>
      <Heading text={`${last.exerciseName} done`} highlight="done" />

      <GlassCard style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
        <Big label={hold ? 'Valid hold' : 'Valid reps'} value={hold ? formatSeconds(s.valid * last.secondsPerRep) : String(s.valid)} accent />
        <Big label="Not counted" value={String(s.flagged.length)} />
        <Big label="Form" value={s.formPct === null ? '—' : `${s.formPct}%`} />
      </GlassCard>

      <GlassCard style={{ gap: space.xs }}>
        {upload === null || busy ? <Text style={type.body}>Saving your set…</Text>
          : upload.state === 'saved' ? (
            <Text style={type.body} accessibilityLiveRegion="polite">
              <Text style={{ color: color.mint, fontFamily: font.bodyBold }}>Saved. </Text>
              {upload.xp === null ? 'XP was added on an earlier try.' : `+${upload.xp} XP · ${upload.tier}`}
              {upload.capped ? ' (some reps came in faster than humanly possible and earned no XP)' : ''}
            </Text>
          ) : (
            <>
              <Text style={[type.body, { color: color.red }]} accessibilityLiveRegion="polite">Not uploaded yet. Your set is saved on this phone.</Text>
              <Text style={type.small}>{upload.error}</Text>
              <Button label="Retry upload" variant="secondary" onPress={again} />
            </>
          )}
        <Text style={type.small}>Only rep results are uploaded. No video ever leaves your phone.</Text>
      </GlassCard>

      {!hold && <WhyCard why={referee.whyBreakdown(last.result.reps, last.result.pausedMs)} />}
      <WrongCountButton report={countReportFor(`solo:${last.sessionId}`)} />

      {s.warning && (
        <GlassCard><Text style={[type.body, { color: color.accent }]}>{s.warning}</Text></GlassCard>
      )}

      {s.flagged.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{hold ? 'Time not counted' : 'Reps not counted'}</Text>
          {s.flagged.map((f) => (
            <GlassCard key={f.rep} style={{ flexDirection: 'row', gap: space.md }} accessible accessibilityLabel={`${hold ? 'Block' : 'Rep'} ${f.rep}: ${f.what}. Fix: ${f.fix ?? ''}`}>
              <Ionicons name="close-circle" size={20} color={color.red} />
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { fontFamily: font.bodyBold }]}>{hold ? `${formatSeconds((f.rep - 1) * last.secondsPerRep)}` : `Rep ${f.rep}`} · {f.what}</Text>
                {f.fix && <Text style={type.small}>Fix: {f.fix}</Text>}
              </View>
            </GlassCard>
          ))}
        </View>
      )}

      {s.tips.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>Counted, but could be cleaner</Text>
          {s.tips.slice(0, 5).map((t) => (
            <Text key={t.rep} style={type.small}>{hold ? formatSeconds((t.rep - 1) * last.secondsPerRep) : `Rep ${t.rep}`}: {t.tip}</Text>
          ))}
        </View>
      )}

      {last.recordingSaved && <Text style={[type.small, { color: color.accent }]}>DEV recording: {last.recordingSaved}</Text>}

      <View style={{ flex: 1 }} />
      <Button label="Another set" variant="secondary" onPress={() => router.replace(`/referee/${last.exerciseId}`)} />
      <Button label="Done" onPress={() => router.replace('/home')} />
    </Screen>
  );
}

function Big({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={{ alignItems: 'center' }} accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={[type.number, { fontSize: 36 }, accent && { color: color.accent }]}>{value}</Text>
      <Text style={type.label}>{label}</Text>
    </View>
  );
}
