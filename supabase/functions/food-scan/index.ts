// Supabase Edge Function: POST { image: base64, media_type, keep } -> { ok, scan_id, items } | { ok: false, reason, message }.
// The Anthropic key lives only here (Supabase secret ANTHROPIC_API_KEY), never in the app.
// The photo is held in memory for the request only. It is written to storage only when keep === true.
import Anthropic from 'npm:@anthropic-ai/sdk@1.18.0';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { analyzeFood, checkImage, friendlyError, MAX_IMAGE_BYTES, SCAN_PROMPT, SCAN_SCHEMA, type MediaType } from '../_shared/food.ts';

const MODEL = 'claude-opus-5-5';
// Latency matters (the user is waiting on the screen). Revisit after measuring accuracy on real meals.
const EFFORT = 'low' as const;
// base64 is 4/3 of the bytes, plus the JSON wrapper.
const MAX_BODY = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 1024;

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
const fail = (reason: string, status = 200) => json({ ok: false, reason, message: friendlyError(reason) }, status);

const anthropic = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), timeout: 60_000, maxRetries: 1 });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  // Size cap before reading the body, then again on what actually arrived.
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail('bad_image', 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return fail('bad_image', 413);

  // Who is asking: verify the user's JWT with Supabase Auth.
  const auth = req.headers.get('Authorization') ?? '';
  const userClient = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: 'sign in first' }, 401);

  let body: { image?: unknown; media_type?: unknown; keep?: unknown };
  let bytes: Uint8Array;
  try {
    body = JSON.parse(raw);
    if (typeof body.image !== 'string') throw new Error('no image');
    bytes = Uint8Array.from(atob(body.image), (c) => c.charCodeAt(0));
  } catch {
    return fail('bad_image', 400);
  }
  const bad = checkImage(bytes, body.media_type);
  if (bad) return fail('bad_image', 400);
  const mediaType = body.media_type as MediaType;

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const { data: scanId, error: claimError } = await admin.rpc('claim_food_scan', { p_user: user.id });
  if (claimError) return claimError.message.includes('rate_limited') ? fail('rate_limited', 429) : fail('api_error', 500);

  const outcome = await analyzeFood(async () => {
    const msg = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      // If the model declines, the API retries on a fallback model inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: EFFORT, format: { type: 'json_schema', schema: SCAN_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: body.image as string } },
          { type: 'text', text: SCAN_PROMPT },
        ],
      }],
    });
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return { stop: msg.stop_reason ?? 'unknown', text };
  });

  if (!outcome.ok) {
    console.error('food-scan failed', scanId, outcome.reason, outcome.detail); // never log the image
    await admin.from('food_scans').update({ status: 'failed', result: { reason: outcome.reason, attempts: outcome.attempts } }).eq('id', scanId);
    return fail(outcome.reason);
  }

  // Opt-in only. If the upload fails we still return the estimate, just without a stored photo.
  let imagePath: string | null = null;
  if (body.keep === true) {
    const path = `${user.id}/${scanId}.${mediaType.split('/')[1]}`;
    const { error } = await admin.storage.from('food-photos').upload(path, bytes, { contentType: mediaType });
    if (error) console.error('food-scan photo not stored', scanId, error.message);
    else imagePath = path;
  }
  await admin.from('food_scans')
    .update({ status: 'done', image_path: imagePath, result: { items: outcome.items, model: MODEL, attempts: outcome.attempts } })
    .eq('id', scanId);
  return json({ ok: true, scan_id: scanId, items: outcome.items, photo_kept: imagePath !== null });
});
