// Deno test of the real handler. fetch is mocked: no Supabase, no network.
import { assert, assertEquals } from 'jsr:@std/assert@1';

Deno.env.set('SUPABASE_URL', 'https://test.supabase.co');
Deno.env.set('SUPABASE_ANON_KEY', 'anon');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service');

let seen: { url: string; method: string; body: string }[] = [];
let files: string[] = [];
let failList = false;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const req = new Request(input, init);
  const body = req.method === 'GET' ? '' : await req.text();
  seen.push({ url: req.url, method: req.method, body });
  if (req.url.endsWith('/auth/v1/user')) {
    return req.headers.get('authorization') === 'Bearer good' ? reply({ id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated' }) : reply({ msg: 'bad' }, 401);
  }
  if (req.url.includes('/storage/v1/object/list/food-photos')) {
    if (failList) return reply({ message: 'boom' }, 500);
    return reply(files.map((name) => ({ name })));
  }
  if (req.url.includes('/storage/v1/object/food-photos') && req.method === 'DELETE') {
    files = [];
    return reply([]);
  }
  // auth-js reads the user before deleting it (GET), then deletes (DELETE).
  if (req.url.includes('/auth/v1/admin/users/11111111-1111-4111-8111-111111111111')) return reply(req.method === 'GET' ? { id: 'x' } : {});
  return new Response('unexpected ' + req.url, { status: 500 });
};

let handler!: (r: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => { handler = h; };
await import('./index.ts');

const post = (body: unknown, token = 'good') =>
  handler(new Request('http://fn/delete-account', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }));
const reset = () => { seen = []; files = []; failList = false; };
const deletes = () => seen.filter((s) => s.url.includes('/admin/users/') && s.method === 'DELETE');

Deno.test('signed out: refused, nothing deleted', async () => {
  reset();
  assertEquals((await post({ confirm: 'DELETE' }, 'bad')).status, 401);
  assertEquals(deletes().length, 0);
});

Deno.test('no typed confirmation: refused', async () => {
  reset();
  assertEquals((await post({})).status, 400);
  assertEquals(deletes().length, 0);
});

Deno.test('photos removed first, then the auth user', async () => {
  reset();
  files = ['scan-1.jpeg', 'scan-2.png'];
  const r = await post({ confirm: 'DELETE' });
  assertEquals(await r.json(), { ok: true });
  const rm = seen.find((s) => s.method === 'DELETE' && s.url.includes('/storage/'))!;
  assertEquals(JSON.parse(rm.body).prefixes, ['11111111-1111-4111-8111-111111111111/scan-1.jpeg', '11111111-1111-4111-8111-111111111111/scan-2.png']);
  assert(seen.indexOf(rm) < seen.indexOf(deletes()[0]), 'storage before user');
});

Deno.test('storage failure: the account is NOT deleted', async () => {
  reset();
  failList = true;
  assertEquals((await post({ confirm: 'DELETE' })).status, 500);
  assertEquals(deletes().length, 0);
});
