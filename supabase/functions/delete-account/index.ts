// Supabase Edge Function: POST { confirm: "DELETE" } with the user's JWT -> { ok: true }.
// Removes the user's stored food photos, then the auth user. Deleting the auth user cascades
// through every table (tested in supabase/tests/zzzzzzz_launch_test.sql).
// Order matters: photos first. If that fails we stop, so no photo is left behind without an owner.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
const CORS = {
  'Access-Control-Allow-Origin': '*', // auth is the bearer token, not cookies
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const BUCKET = 'food-photos';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const auth = req.headers.get('Authorization') ?? '';
  const userClient = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: 'sign in first' }, 401);

  // A typed confirmation, so a stray call can't wipe an account.
  const body = await req.json().catch(() => null);
  if (body?.confirm !== 'DELETE') return json({ error: 'confirm with "DELETE"' }, 400);

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  // Photos live under <user id>/. list() pages at 100; at most 30 scans a day keeps this loop short.
  for (let page = 0; page < 1000; page++) {
    const { data: files, error } = await admin.storage.from(BUCKET).list(user.id, { limit: 100 });
    if (error) return json({ error: 'Could not delete your photos. Nothing was deleted; try again.' }, 500);
    if (!files?.length) break;
    const { error: rmError } = await admin.storage.from(BUCKET).remove(files.map((f) => `${user.id}/${f.name}`));
    if (rmError) return json({ error: 'Could not delete your photos. Nothing was deleted; try again.' }, 500);
  }
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) {
    console.error('delete-account failed', error.message); // no user id in logs
    return json({ error: 'Could not delete your account. Try again, or contact support.' }, 500);
  }
  return json({ ok: true });
});
