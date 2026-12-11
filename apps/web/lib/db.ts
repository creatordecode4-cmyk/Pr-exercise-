// Browser Supabase client, created on first use so a build without env vars still works.
// Only the public anon key is used; Row-level security decides what each user can read.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { friendlyError } from '@pr/core';

let client: SupabaseClient | null = null;

/** null when the app was built without NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY. */
export function db(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return (client ??= createClient(url, key));
}

/** Error text for people. Offline (as the browser knows it) wins over whatever the request said. */
export function friendly(e: unknown, online: boolean): string {
  return online ? friendlyError(e) : "You're offline. Connect to the internet and try again.";
}
