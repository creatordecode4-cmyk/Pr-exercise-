# Database setup from a phone (Supabase SQL Editor)

For an **empty** Supabase project. These files are all of `supabase/migrations`, in order, cut into 4 pieces
small enough to paste. They contain no keys or secrets.

## Steps
1. Supabase dashboard > your project > **SQL Editor** > **New query**.
2. Open `01_setup.sql` here (GitHub > file > "Raw" > select all > copy). Paste the **whole** file. Tap **Run**.
   - Supabase may warn about "destructive operations" (a constraint is replaced in chunk 04, and grants are revoked). That is expected: choose **Run this query**.
   - Wait for "Success. No rows returned" (chunk 04 returns one row: the number of profiles it created for people who signed in before setup).
3. New query, then do the same with `02_setup.sql`, `03_setup.sql`, `04_setup.sql`. **In this order. Each one once.**

| Chunk | Size | Migrations | What it creates |
|---|---|---|---|
| `01_setup.sql` | 29.4 KB | `init`, `secure_xp`, `referee_flags`, `your_pace` | all core tables: `profiles` (+ auto-create on sign-up), friendships, exercises, workout sessions, rep events, ranks, battles + results, plans, daily tasks, meals, food scans; Row-Level Security on every table; server-side XP (`finish_session`); public name + avatar view `profile_cards`; referee flags; form averages |
| `02_setup.sql` | 25.9 KB | `battles` | usernames, online presence, friend requests by username, async 1v1 challenges, server-side winner (`judge_battle`) and battle XP |
| `03_setup.sql` | 25.7 KB | `food`, `replay`, `live` | food-scan claim + meal logging functions, private `food-photos` storage bucket and its policies, battle replay, live battles (timing rules, Realtime channel policies) |
| `04_setup.sql` | 17.4 KB | `launch`, `signup_name`, `backfill_profiles` | 16+ age rule, notification settings and queue, push tokens, anonymous analytics/error log, feedback; sign-up name from the web form; profiles for anyone who signed in before setup |

## Check it worked
Run this in a new query:
```sql
select version, name from supabase_migrations.schema_migrations order by version;  -- 11 rows
select count(*) from public.profiles;                                           -- your existing users
```
Then reload the web app: the "Could not find the table 'public.profiles'" message should be gone.

## If a chunk fails
Each chunk is one transaction: on an error **nothing from that chunk is saved**. Fix the cause and run the same chunk again.
Running a chunk that already succeeded fails with `relation ... already exists` and changes nothing. Go on with the next chunk.

## Not done by these files
- **Weekly summary schedule:** only created if the `pg_cron` extension is on, and new projects have it off. To turn it on: Database > Extensions > `pg_cron`, then run
  `select cron.schedule('weekly-summary', '0 12 * * 0', 'select public.queue_weekly_summaries()');`
- **Edge Functions, their secrets, and the every-minute push job:** see the main README (they need the service key, which never goes in SQL files or the web app).

## Later: Supabase CLI
Each chunk records its migrations in `supabase_migrations.schema_migrations` (the CLI's own table), so a later `supabase db push` skips them.

Regenerate after adding a migration: `node --experimental-strip-types supabase/build-setup.ts` (`npm run test:db` fails if you forget).
