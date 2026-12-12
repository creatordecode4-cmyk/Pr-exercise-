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
  return (client ??= createClient(url, key, {
    // PKCE: OAuth, email-confirm and reset links come back to /auth/callback with ?code=, which that
    // page exchanges itself. detectSessionInUrl off so the SDK doesn't spend the code first.
    auth: { flowType: 'pkce', detectSessionInUrl: false },
  }));
}

/** Is Google sign-in switched on in Supabase? Checked before leaving the page, so a disabled
 *  provider shows a sentence here instead of Supabase's raw JSON error page. null = unknown. */
export async function googleEnabled(): Promise<boolean | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    if (!res.ok) return null;
    const body = (await res.json()) as { external?: { google?: boolean } };
    return body.external?.google === true;
  } catch {
    return null;
  }
}

/** Error text for people. Offline (as the browser knows it) wins over whatever the request said. */
export function friendly(e: unknown, online: boolean): string {
  return online ? friendlyError(e) : "You're offline. Connect to the internet and try again.";
}
