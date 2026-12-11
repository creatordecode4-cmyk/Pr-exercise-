// Deno test of the real handler. fetch is mocked: no Supabase, no Anthropic API, no network.
// Run: npm run test:fn  (needs Deno; `npx deno` works)
import { assert, assertEquals } from 'jsr:@std/assert@1';

Deno.env.set('ANTHROPIC_API_KEY', 'test-key');
Deno.env.set('SUPABASE_URL', 'https://test.supabase.co');
Deno.env.set('SUPABASE_ANON_KEY', 'anon');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service');

type Seen = { url: string; method: string; body: string };
let seen: Seen[] = [];
let modelReplies: string[] = [];
let claim: { status: number; body: unknown } = { status: 200, body: 'scan-1' };

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const req = new Request(input, init);
  const url = req.url;
  seen.push({ url, method: req.method, body: req.method === 'GET' ? '' : await req.text() });
  if (url.endsWith('/auth/v1/user')) {
    return req.headers.get('authorization') === 'Bearer good'
      ? reply({ id: 'user-1', aud: 'authenticated', role: 'authenticated' })
      : reply({ msg: 'bad jwt' }, 401);
  }
  if (url.includes('/rest/v1/rpc/claim_food_scan')) return reply(claim.body, claim.status);
  if (url.includes('/rest/v1/food_scans')) return new Response(null, { status: 204 });
  if (url.includes('/storage/v1/object/food-photos/')) return reply({ Key: 'k' });
  if (url.startsWith('https://api.anthropic.com/')) {
    const text = modelReplies.shift() ?? 'nope';
    return reply({
      id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
      content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  }
  return new Response('unexpected ' + url, { status: 500 });
};

let handler!: (r: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => { handler = h; };
await import('./index.ts');

const jpeg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, ...new Array(50).fill(1)));
const good = JSON.stringify({ items: [{ name: 'Idli x3', grams: 120, kcal: 175, protein_g: 6, carbs_g: 36, fat_g: 1, confidence: 0.8 }] });
const post = (body: unknown, token = 'good') =>
  handler(new Request('http://fn/food-scan', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }));
const reset = () => { seen = []; modelReplies = []; claim = { status: 200, body: 'scan-1' }; };
const hits = (part: string) => seen.filter((s) => s.url.includes(part));

Deno.test('signed-out request is refused before anything costs money', async () => {
  reset();
  const r = await post({ image: jpeg, media_type: 'image/jpeg' }, 'bad');
  assertEquals(r.status, 401);
  assertEquals(hits('anthropic').length, 0);
});

Deno.test('oversized body is refused without reading it into the model', async () => {
  reset();
  const r = await post({ image: 'A'.repeat(2_100_000), media_type: 'image/jpeg' });
  assertEquals(r.status, 413);
  assertEquals(hits('anthropic').length + hits('auth').length, 0);
});

Deno.test('fake image (wrong magic bytes) is refused', async () => {
  reset();
  const r = await post({ image: btoa('GIF89a-not-a-jpeg'), media_type: 'image/jpeg' });
  assertEquals(r.status, 400);
  assertEquals((await r.json()).reason, 'bad_image');
  assertEquals(hits('anthropic').length, 0);
});

Deno.test('rate limit: no model call', async () => {
  reset();
  claim = { status: 400, body: { message: 'rate_limited', code: 'P0001' } };
  const r = await post({ image: jpeg, media_type: 'image/jpeg' });
  assertEquals(r.status, 429);
  assertEquals((await r.json()).reason, 'rate_limited');
  assertEquals(hits('anthropic').length, 0);
});

Deno.test('success: items back, request shape right, photo NOT stored by default', async () => {
  reset();
  modelReplies = [good];
  const r = await post({ image: jpeg, media_type: 'image/jpeg' });
  const out = await r.json();
  assertEquals(out.ok, true);
  assertEquals(out.items[0].name, 'Idli x3');
  assertEquals(out.photo_kept, false);
  const call = JSON.parse(hits('anthropic')[0].body);
  assertEquals(call.model, 'claude-opus-5-5');
  assertEquals(call.output_config.format.type, 'json_schema');
  assertEquals(call.messages[0].content[0].source.data, jpeg);
  assert(!JSON.stringify(call).includes('test-key'), 'key only in headers');
  assertEquals(hits('/storage/').length, 0);
  const update = JSON.parse(hits('/rest/v1/food_scans')[0].body);
  assertEquals(update.status, 'done');
  assertEquals(update.image_path, null);
});

Deno.test('keep=true stores the photo under the user folder', async () => {
  reset();
  modelReplies = [good];
  const out = await (await post({ image: jpeg, media_type: 'image/jpeg', keep: true })).json();
  assertEquals(out.photo_kept, true);
  assert(hits('/storage/v1/object/food-photos/user-1/scan-1.jpeg').length === 1);
});

Deno.test('invalid JSON twice: one retry, then friendly fallback and failed row', async () => {
  reset();
  modelReplies = ['{"items":[{"name":"x"}]}', 'still bad', good];
  const out = await (await post({ image: jpeg, media_type: 'image/jpeg' })).json();
  assertEquals(out.ok, false);
  assertEquals(out.reason, 'invalid');
  assert(out.message.includes('by hand'));
  assertEquals(hits('anthropic').length, 2);
  assertEquals(JSON.parse(hits('/rest/v1/food_scans')[0].body).status, 'failed');
});
