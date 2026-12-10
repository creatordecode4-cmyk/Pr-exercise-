// Supabase Edge Function, called every minute by pg_cron (README): drains public.notification_queue.
// Not for the app: it needs PUSH_CRON_SECRET. Rules (types off, quiet hours, stale) live in
// packages/core/notifications.ts and are unit-tested there.
// Revisit: if `supabase functions deploy` cannot bundle the import below, copy that file into _shared/.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { decidePush, DEFAULT_PREFS, pushText, type PushKind, type PushPrefs } from '../../../packages/core/notifications.ts';

const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
const EXPO_URL = 'https://exp.host/--/api/v2/push/send';

type Row = { id: number; kind: PushKind; data: Record<string, unknown>; created_at: string; prefs: Partial<PushPrefs> | null; tokens: string[] };

/** Same-length strings compared without an early exit. */
function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  if (!sameSecret(req.headers.get('Authorization') ?? '', `Bearer ${env('PUSH_CRON_SECRET')}`)) return new Response('no', { status: 401 });

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const { data, error } = await admin.rpc('claim_notifications', { p_limit: 100 });
  if (error) return new Response(error.message, { status: 500 });
  const rows = (data ?? []) as Row[];
  const now = new Date();

  const sent: number[] = [], dropped: number[] = [];
  const retry: { id: number; at: string }[] = [];
  const messages: { to: string; title: string; body: string; data: unknown; sound: 'default' }[] = [];
  for (const r of rows) {
    const d = decidePush(r.prefs ? { ...DEFAULT_PREFS, ...r.prefs } : null, r.kind, r.data, new Date(r.created_at), now);
    if (!d.send) {
      if (d.drop) dropped.push(r.id); else retry.push({ id: r.id, at: d.retryAt.toISOString() });
      continue;
    }
    if (!r.tokens.length) { dropped.push(r.id); continue; }
    const { title, body } = pushText(r.kind, r.data);
    // Tap opens the battle; nothing else rides along.
    for (const to of r.tokens) messages.push({ to, title, body, data: { kind: r.kind, battle: r.data.battle ?? null }, sound: 'default' });
    sent.push(r.id);
  }

  // Expo takes 100 messages per request. A failed request leaves its rows claimed: retried in 5 min.
  const dead: string[] = [];
  const failed = new Set<string>();
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    const token = Deno.env.get('EXPO_ACCESS_TOKEN');
    const res = await fetch(EXPO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(chunk),
    }).catch(() => null);
    if (!res?.ok) { chunk.forEach((m) => failed.add(m.to)); continue; }
    const tickets = ((await res.json()).data ?? []) as { status: string; details?: { error?: string } }[];
    tickets.forEach((t, k) => { if (t.details?.error === 'DeviceNotRegistered') dead.push(chunk[k].to); });
  }
  // Revisit: Expo receipts (second check, ~15 min later) are not read yet; only ticket errors are.
  const ok = sent.filter((id) => !rows.find((r) => r.id === id)!.tokens.some((t) => failed.has(t)));

  if (ok.length) await admin.from('notification_queue').update({ sent_at: now.toISOString() }).in('id', ok);
  if (dropped.length) await admin.from('notification_queue').delete().in('id', dropped);
  for (const r of retry) await admin.from('notification_queue').update({ send_after: r.at, claimed_at: null }).eq('id', r.id);
  if (dead.length) await admin.from('push_tokens').delete().in('token', dead);
  return Response.json({ claimed: rows.length, sent: ok.length, dropped: dropped.length, deferred: retry.length, dead_tokens: dead.length });
});
