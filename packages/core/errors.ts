// Error text people can act on. Shared by the phone and web apps.

const NETWORK = /network request failed|failed to fetch|fetch failed|load failed|networkerror|timed? ?out|ECONN|ENOTFOUND/i;

export const OFFLINE_TEXT = "Can't reach the server. Check your internet connection, then try again.";

/** Network failures become one plain sentence; other messages pass through (they are already written for people). */
export function friendlyError(e: unknown): string {
  const m = (e instanceof Error ? e.message : typeof e === 'string' ? e : '').trim();
  if (!m) return 'Something went wrong. Try again.';
  return NETWORK.test(m) ? OFFLINE_TEXT : m;
}
