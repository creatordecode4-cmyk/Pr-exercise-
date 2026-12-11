// Deno test of the real handler. fetch is mocked: no Supabase, no Expo, no network.
import { assert, assertEquals } from 'jsr:@std/assert@1';

Deno.env.set('SUPABASE_URL', 'https://test.supabase.co');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service');
Deno.env.set('PUSH_CRON_SECRET', 'cron-secret');

let seen: { url: string; method: string; body: string }[] = [];
let queue: unknown[] = [];
let expoDown = false;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const req = new Request(input, init);
  const body = req.method === 'GET' ? '' : await req.text();
  seen.push({ url: req.url, method: req.method, body });
  if (req.url.includes('/rpc/claim_notifications')) return reply(queue);
  if (req.url.startsWith('https://exp.host/')) {
    if (expoDown) return reply({ errors: ['down'] }, 503);
    const msgs = JSON.parse(body) as { to: string }[];
    return reply({ data: msgs.map((m) => m.to.includes('dead') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'x' }) });
  }
  if (req.url.includes('/rest/v1/')) return new Response(null, { status: 204 });
  return new Response('unexpected ' + req.url, { status: 500 });
};

let handler!: (r: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => { handler = h; };
await import('./index.ts');

const run = (secret = 'cron-secret') => handler(new Request('http://fn/send-push', { method: 'POST', headers: { Authorization: `Bearer ${secret}` } }));
const now = new Date().toISOString();
const day = { quiet_start: 0, quiet_end: 0, tz: 'UTC' }; // no quiet hours
const row = (id: number, extra: Record<string, unknown> = {}) =>
  ({ id, kind: 'result_ready', data: { exercise: 'Push-up', battle: 'b1' }, created_at: now, prefs: day, tokens: ['ExponentPushToken[aaaaaaaaaaaa]'], ...extra });
const hit = (part: string, method?: string) => seen.filter((s) => s.url.includes(part) && (!method || s.method === method));

Deno.test('wrong secret: refused, nothing claimed', async () => {
  seen = []; queue = [row(1)];
  assertEquals((await run('nope')).status, 401);
  assertEquals(hit('claim_notifications').length, 0);
});

Deno.test('send, drop (type off), defer (quiet hours), dead token cleaned up', async () => {
  seen = []; expoDown = false;
  queue = [
    row(1, { tokens: ['ExponentPushToken[aaaaaaaaaaaa]', 'ExponentPushToken[deadaaaaaaaa]'] }),
    row(2, { prefs: { ...day, result_ready: false } }),
    row(3, { prefs: { quiet_start: 0, quiet_end: 23, tz: 'UTC' }, kind: 'challenge_accepted' }),
  ];
  const out = await (await run()).json();
  // Row 3 is deferred unless the test runs during 23:00 UTC.
  assertEquals(out.sent, new Date().getUTCHours() === 23 ? 2 : 1);
  assertEquals(out.dropped, 1);
  assertEquals(out.dead_tokens, 1);
  const msgs = JSON.parse(hit('exp.host')[0].body);
  assertEquals(msgs[0].body, 'Your Push-up battle is judged. See who won.');
  assert(!JSON.stringify(msgs).includes('name'), 'no names in the payload');
  assert(hit('/rest/v1/notification_queue', 'DELETE')[0].url.includes('in.%282%29'));
  assert(hit('/rest/v1/push_tokens', 'DELETE')[0].url.includes('dead'));
});

Deno.test('Expo down: rows stay unsent (claimed, retried later)', async () => {
  seen = []; expoDown = true; queue = [row(7)];
  const out = await (await run()).json();
  assertEquals(out.sent, 0);
  assertEquals(hit('/rest/v1/notification_queue', 'PATCH').length, 0);
});
