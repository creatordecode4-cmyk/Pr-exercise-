// Friends: add by username or invite link, answer requests, remove. Shows name + avatar only.
import { useState } from 'react';
import { ActivityIndicator, Share, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BRAND } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { Field } from '../components/Field';
import { useAuth } from '../lib/auth';
import { acceptFriend, inviteLink, name, removeFriend, requestFriend, useSocial, type Card } from '../lib/battles';
import { color, space, type } from '../theme';
import { ErrorNote } from '../components/ErrorNote';

export default function Friends() {
  const { session } = useAuth();
  const me = session?.user.id;
  const { add } = useLocalSearchParams<{ add?: string }>(); // from an invite link
  const { data, error, reload } = useSocial(me);
  const [username, setUsername] = useState(add ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!me) return null;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      reload();
    }
  };
  const addFriend = () => {
    const u = username.trim().replace(/^@/, '');
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(u)) return setMsg({ ok: false, text: 'Usernames are 3–20 letters, numbers or _' });
    run(async () => {
      const c = await requestFriend(u);
      setUsername('');
      setMsg({ ok: true, text: `Request sent to ${name(c)}` });
    });
  };
  const share = () => data?.username && Share.share({
    message: `Battle me on ${BRAND.name}! Add me: @${data.username} ${inviteLink(data.username)}`,
  });

  return (
    <Screen>
      <Heading text="Your friends" highlight="friends" />
      {error && <ErrorNote what="load friends" error={error} onRetry={reload} />}
      {!data && !error && <ActivityIndicator color={color.accent} accessibilityLabel="Loading friends" />}

      <GlassCard style={{ gap: space.sm }}>
        <Text style={type.label}>Your username</Text>
        <Text style={type.h2} selectable accessibilityLabel={`Your username ${data?.username ?? ''}`}>@{data?.username ?? '…'}</Text>
        <Button label="Share invite link" variant="secondary" onPress={data?.username ? share : undefined}
          icon={<Ionicons name="share-outline" size={18} color={color.text} />} />
      </GlassCard>

      <Field label="Add by username" value={username} onChangeText={setUsername} placeholder="e.g. aman" autoCapitalize="none"
        autoCorrect={false} maxLength={21} returnKeyType="send" onSubmitEditing={addFriend} />
      <Button label={busy ? 'Sending…' : 'Send friend request'} onPress={busy ? undefined : addFriend} />
      {msg && <Text style={[type.small, { color: msg.ok ? color.mint : color.red }]} accessibilityLiveRegion="polite">{msg.text}</Text>}

      {!!data?.incoming.length && <Text style={type.label}>Requests</Text>}
      {data?.incoming.map((c) => (
        <Person key={c.id} card={c} sub="Wants to be friends">
          <Button variant="secondary" label="Decline" onPress={busy ? undefined : () => run(() => removeFriend(me, c.id))} />
          <Button label="Accept" onPress={busy ? undefined : () => run(() => acceptFriend(me, c.id), `You and ${name(c)} are friends`)} />
        </Person>
      ))}

      {!!data?.outgoing.length && <Text style={type.label}>Sent</Text>}
      {data?.outgoing.map((c) => (
        <Person key={c.id} card={c} sub="Waiting for an answer">
          <Button variant="secondary" label="Cancel" onPress={busy ? undefined : () => run(() => removeFriend(me, c.id))} />
        </Person>
      ))}

      <Text style={type.label}>Friends · {data?.friends.length ?? 0}</Text>
      {data?.friends.length === 0 && <Text style={type.small}>No friends yet. Share your invite link to get your first battle going.</Text>}
      {data?.friends.map((c) => (
        <Person key={c.id} card={c} sub={c.online ? 'Online' : 'Offline'} online={!!c.online}>
          <RemoveButton label={name(c)} onRemove={() => run(() => removeFriend(me, c.id))} />
        </Person>
      ))}

      <Button label="Back to battles" variant="secondary" onPress={() => router.replace('/battle')} />
    </Screen>
  );
}

function Person({ card, sub, online, children }: { card: Card; sub: string; online?: boolean; children: React.ReactNode }) {
  return (
    <GlassCard style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <Avatar name={name(card)} ring="blue" />
      <View style={{ flex: 1 }}>
        <Text style={type.h3} numberOfLines={1}>{name(card)}</Text>
        <Text style={[type.small, online && { color: color.mint }]}>{sub}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>{children}</View>
    </GlassCard>
  );
}

/** Two taps: removing a friend can't be undone from their side. */
function RemoveButton({ label, onRemove }: { label: string; onRemove: () => void }) {
  const [sure, setSure] = useState(false);
  return sure
    ? <Button label={`Remove ${label}?`} variant="secondary" onPress={onRemove} />
    : <Button label="Remove" variant="secondary" onPress={() => setSure(true)} />;
}
