// Error text people can act on. Shared by the phone and web apps.

const NETWORK = /network request failed|failed to fetch|fetch failed|load failed|networkerror|timed? ?out|ECONN|ENOTFOUND/i;

export const OFFLINE_TEXT = "Can't reach the server. Check your internet connection, then try again.";

/** Network failures become one plain sentence; other messages pass through (they are already written for people). */
export function friendlyError(e: unknown): string {
  const m = (e instanceof Error ? e.message : typeof e === 'string' ? e : '').trim();
  if (!m) return 'Something went wrong. Try again.';
  return NETWORK.test(m) ? OFFLINE_TEXT : m;
}

/**
 * Error text safe for the anonymous error log: emails, UUIDs, tokens/URLs and long numbers become
 * placeholders, then cut to 200 chars. The server (log_event) refuses anything that still looks personal.
 */
export function scrub(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, '<url>')
    .replace(/[^\s@]+@[^\s@]+/g, '<email>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\b(eyJ|ExponentPushToken|sk-)[\w.\-[\]]+/g, '<token>')
    .replace(/\+?\d[\d -]{4,}\d/g, '<n>')
    .slice(0, 200);
}
