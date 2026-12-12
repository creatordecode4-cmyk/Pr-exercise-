-- PR Exercise database setup: chunk 04 of 04. Paste the WHOLE file into Supabase > SQL Editor, then Run.
-- Run the chunks in order (see README.md). One transaction: if anything fails, nothing from this chunk is saved.
-- Contains: 20261218000000_launch.sql, 20261219000000_signup_name.sql, 20261220000000_backfill_profiles.sql
-- Generated from supabase/migrations by supabase/build-setup.ts. Do not edit by hand. No keys or secrets.
begin;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);

-- ======================= 20261218000000_launch.sql =======================
-- Phase 9: launch readiness.
--   1. Age gate: 16+.
--   2. Push notifications: per-type settings, quiet hours, device tokens, a queue filled by triggers.
--   3. Privacy-friendly analytics + error log: no user id stored, per-user daily quota, no emails/ids in props.
--   4. In-app feedback, rate-limited.
-- Account deletion is the delete-account edge function: deleting auth.users cascades through every table.

-- ---------- 1. Age 16+ ----------
-- Fails loudly if a stored profile is under 16 (pre-launch there are none); it never rewrites data.
alter table public.profiles drop constraint profiles_age_check;
alter table public.profiles add constraint profiles_age_check check (age between 16 and 100);

-- ---------- 2. Notifications ----------

create table public.notification_prefs (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  challenge_received boolean not null default true,
  challenge_accepted boolean not null default true,
  result_ready boolean not null default true,
  weekly_summary boolean not null default true,
  -- Local hours, [start, end). start = end means no quiet hours.
  quiet_start smallint not null default 22 check (quiet_start between 0 and 23),
  quiet_end smallint not null default 8 check (quiet_end between 0 and 23),
  tz text not null default 'UTC' check (char_length(tz) <= 64),
  updated_at timestamptz not null default now()
);
-- An unknown time zone would break quiet hours: `at time zone` raises on a bad name.
create function public.check_prefs_tz() returns trigger language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.tz;
  new.updated_at := now();
  return new;
end $$;
create trigger notification_prefs_tz before insert or update on public.notification_prefs
  for each row execute function public.check_prefs_tz();
alter table public.notification_prefs enable row level security;
create policy "own prefs read" on public.notification_prefs for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own prefs insert" on public.notification_prefs for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own prefs update" on public.notification_prefs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke delete on public.notification_prefs from anon, authenticated;

-- Expo push tokens. Written only through register_push_token so one device belongs to one account.
create table public.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke insert, update on public.push_tokens from anon, authenticated;
create policy "own tokens read" on public.push_tokens for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own tokens delete" on public.push_tokens for delete to authenticated
  using (user_id = (select auth.uid()));

create function public.register_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  -- A shared phone moves to whoever signed in last on it.
  insert into public.push_tokens (token, user_id) values (p_token, me)
    on conflict (token) do update set user_id = me, created_at = now();
  -- Keep the 5 newest devices per account.
  delete from public.push_tokens where user_id = me and token not in (
    select token from public.push_tokens where user_id = me order by created_at desc limit 5);
end $$;
revoke all on function public.register_push_token(text) from public, anon;
grant execute on function public.register_push_token(text) to authenticated;

-- Filled by triggers, drained by the send-push edge function (service role). No client access.
create table public.notification_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('challenge_received', 'challenge_accepted', 'result_ready', 'weekly_summary')),
  battle_id uuid references public.battles (id) on delete cascade,
  data jsonb not null default '{}',
  send_after timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notification_queue (send_after) where sent_at is null;
alter table public.notification_queue enable row level security;
revoke all on public.notification_queue from anon, authenticated;

-- Push text names the exercise only: no friend names or scores go to Apple/Google.
create function public.queue_battle_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ex text := (select name from public.exercises where id = new.exercise_id);
  d jsonb := jsonb_build_object('exercise', ex, 'live', new.mode = 'live', 'battle', new.id);
begin
  -- send_live_challenge inserts an async row, then flips mode: a live invite is playable at once.
  if new.mode = 'live' and old.mode is distinct from 'live' and new.status = 'pending' then
    insert into public.notification_queue (user_id, kind, battle_id, data) values (new.opponent_id, 'challenge_received', new.id, d);
  end if;
  if new.status is not distinct from old.status then return new; end if;
  -- An async challenge is playable for the opponent only after the challenger has played.
  if new.status = 'waiting' and old.status = 'pending' then
    insert into public.notification_queue (user_id, kind, battle_id, data) values (new.opponent_id, 'challenge_received', new.id, d);
  elsif new.status = 'accepted' then
    insert into public.notification_queue (user_id, kind, battle_id, data) values (new.challenger_id, 'challenge_accepted', new.id, d);
  elsif new.status in ('done', 'left') and old.status not in ('done', 'left') then
    insert into public.notification_queue (user_id, kind, battle_id, data)
      values (new.challenger_id, 'result_ready', new.id, d), (new.opponent_id, 'result_ready', new.id, d);
  end if;
  -- 'flagged' waits for review: the result is not ready until it turns 'done'.
  return new;
end $$;
create trigger battles_push after update of status, mode on public.battles
  for each row execute function public.queue_battle_push();

/** Weekly summary for everyone who wants it. Scheduled with pg_cron (README), or run by hand. */
create function public.queue_weekly_summaries() returns integer
language sql security definer set search_path = '' as $$
  with ins as (
    insert into public.notification_queue (user_id, kind, data)
    select p.id, 'weekly_summary', jsonb_build_object(
      'sets', (select count(*) from public.workout_sessions s where s.user_id = p.id and s.started_at > now() - interval '7 days'),
      'reps', (select coalesce(sum(valid_reps), 0) from public.workout_sessions s where s.user_id = p.id and s.started_at > now() - interval '7 days'))
    from public.profiles p
    left join public.notification_prefs n on n.user_id = p.id
    where coalesce(n.weekly_summary, true)
      and exists (select 1 from public.push_tokens t where t.user_id = p.id)
    returning 1)
  select count(*)::integer from ins $$;
revoke all on function public.queue_weekly_summaries() from public, anon, authenticated;
grant execute on function public.queue_weekly_summaries() to service_role;

/**
 * The sender claims due rows (skip locked: two runs never send the same row twice) with what it
 * needs to decide: the user's settings and device tokens. A claim older than 5 minutes is retried.
 */
create function public.claim_notifications(p_limit integer default 100) returns jsonb
language sql security definer set search_path = '' as $$
  with due as (
    select q.id from public.notification_queue q
    where q.sent_at is null and q.send_after <= now()
      and (q.claimed_at is null or q.claimed_at < now() - interval '5 minutes')
    order by q.send_after limit least(greatest(p_limit, 1), 500)
    for update skip locked),
  claimed as (
    update public.notification_queue q set claimed_at = now() from due where q.id = due.id
    returning q.*)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'data', c.data, 'created_at', c.created_at,
    'prefs', (select to_jsonb(n) - 'user_id' from public.notification_prefs n where n.user_id = c.user_id),
    'tokens', (select coalesce(jsonb_agg(t.token), '[]') from public.push_tokens t where t.user_id = c.user_id))), '[]')
  from claimed c $$;
revoke all on function public.claim_notifications(integer) from public, anon, authenticated;
grant execute on function public.claim_notifications(integer) to service_role;

-- Pre-existing pg_cron (hosted Supabase): weekly summary on Sunday 12:00 UTC (17:30 IST).
-- The every-minute call to send-push needs the project URL + service key, so it is set up by hand (README).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('weekly-summary', '0 12 * * 0', 'select public.queue_weekly_summaries()');
  end if;
end $$;

-- ---------- 3. Analytics + error log ----------
-- No user id, no device id, created_at rounded to the hour. Who sent what is unknowable from this table.
create table public.app_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('event', 'error')),
  name text not null check (name ~ '^[a-z][a-z0-9_.]{1,39}$'),
  props jsonb not null default '{}',
  app_version text check (app_version ~ '^[0-9A-Za-z.+-]{1,20}$'),
  platform text check (platform in ('ios', 'android', 'web')),
  created_at timestamptz not null default date_trunc('hour', now())
);
alter table public.app_events enable row level security;
revoke all on public.app_events from anon, authenticated;

-- The only per-user trace: how many events today, to stop one account flooding the table.
create table public.event_quota (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null default current_date,
  n integer not null default 0,
  primary key (user_id, day)
);
alter table public.event_quota enable row level security;
revoke all on public.event_quota from anon, authenticated;

/**
 * Props: at most 8 keys; values are numbers, booleans or strings up to 200 chars. Strings that look
 * like an email, a UUID or a phone number are refused, so personal data can't land here by mistake.
 * Returns false (not an error) when the daily quota is used up: telemetry must never break the app.
 */
create function public.log_event(p_kind text, p_name text, p_props jsonb default '{}',
  p_app_version text default null, p_platform text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  used integer;
  v jsonb;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_props, '{}')) <> 'object' or (select count(*) from jsonb_object_keys(coalesce(p_props, '{}'))) > 8 then
    raise exception 'props: an object with at most 8 keys' using errcode = '22023';
  end if;
  for v in select value from jsonb_each(coalesce(p_props, '{}')) loop
    if jsonb_typeof(v) not in ('number', 'boolean', 'string')
       or jsonb_typeof(v) = 'string' and (
         char_length(v #>> '{}') > 200
         or v #>> '{}' ~ '@'
         or v #>> '{}' ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
         or v #>> '{}' ~ '[0-9][0-9 -]{7,}[0-9]') then
      raise exception 'props: personal-looking or oversized value' using errcode = '22023';
    end if;
  end loop;
  insert into public.event_quota as q (user_id) values (me)
    on conflict (user_id, day) do update set n = q.n + 1 returning n into used;
  delete from public.event_quota where user_id = me and day < current_date;
  if used >= 200 then return false; end if;
  insert into public.app_events (kind, name, props, app_version, platform)
    values (p_kind, p_name, coalesce(p_props, '{}'), p_app_version, p_platform);
  return true;
end $$;
revoke all on function public.log_event(text, text, jsonb, text, text) from public, anon;
grant execute on function public.log_event(text, text, jsonb, text, text) to authenticated;

-- ---------- 4. Feedback ----------
-- Linked to the user so we can reply in-app later; deleted with the account.
create table public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  app_version text check (app_version ~ '^[0-9A-Za-z.+-]{1,20}$'),
  platform text check (platform in ('ios', 'android', 'web')),
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
create index on public.feedback (user_id, created_at desc);

create function public.send_feedback(p_body text, p_app_version text default null, p_platform text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if (select count(*) from public.feedback where user_id = me and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Feedback limit reached (5 a day). Thank you, try again tomorrow.' using errcode = 'P0001';
  end if;
  insert into public.feedback (user_id, body, app_version, platform) values (me, trim(p_body), p_app_version, p_platform);
end $$;
revoke all on function public.send_feedback(text, text, text) from public, anon;
grant execute on function public.send_feedback(text, text, text) to authenticated;
insert into supabase_migrations.schema_migrations (version, name) values ('20261218000000', 'launch');

-- ======================= 20261219000000_signup_name.sql =======================
-- Web sign-up sends the chosen name as user metadata `name` (Google sends `full_name`, and also `name`).
-- Same trigger and same profiles table as before; it now reads either key. Blank falls back to the email prefix.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  name text := left(coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(new.email, '@', 1)), 40);
begin
  insert into public.profiles (id, display_name, avatar_url, username)
  values (new.id, name, left(new.raw_user_meta_data ->> 'avatar_url', 500), public.new_username(name));
  return new;
end;
$$;
insert into supabase_migrations.schema_migrations (version, name) values ('20261219000000', 'signup_name');

-- ======================= 20261220000000_backfill_profiles.sql =======================
-- Users who signed in before the tables existed have an auth.users row but no profile (the trigger only
-- fires on new sign-ups), so the app shows "profile missing". Create the missing rows, same rules as the trigger.
-- Safe to run any number of times: it only fills gaps.
create or replace function public.backfill_profiles()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
  n integer := 0;
  name text;
begin
  -- One row at a time so new_username sees the usernames given earlier in this loop (no duplicates).
  for u in select a.id, a.email, a.raw_user_meta_data as meta from auth.users a
           where not exists (select 1 from public.profiles p where p.id = a.id) loop
    name := left(coalesce(nullif(trim(u.meta ->> 'full_name'), ''), nullif(trim(u.meta ->> 'name'), ''),
                          split_part(u.email, '@', 1)), 40);
    insert into public.profiles (id, display_name, avatar_url, username)
    values (u.id, name, left(u.meta ->> 'avatar_url', 500), public.new_username(name))
    on conflict (id) do nothing;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.backfill_profiles() from public, anon, authenticated;

select public.backfill_profiles();
insert into supabase_migrations.schema_migrations (version, name) values ('20261220000000', 'backfill_profiles');

commit;
