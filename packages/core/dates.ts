// Calendar dates as 'YYYY-MM-DD' strings (the user's local date). Weeks start on Monday.
const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (d: string, n: number) => fmt(toUtc(d) + n * 86_400_000);
/** 0 = Monday ... 6 = Sunday. */
export const weekday = (d: string) => (new Date(toUtc(d)).getUTCDay() + 6) % 7;
export const weekStart = (d: string) => addDays(d, -weekday(d));
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
/** Today's date where the user is (not UTC). */
export const localToday = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
