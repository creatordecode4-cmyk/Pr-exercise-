-- PR Exercise database setup: PART 04 of 09 (from old chunk 02). Paste the WHOLE file, then Run.
-- Last line must be: commit;   Run parts in order, each once.
begin;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);

-- ======================= 20261214000000_battles.sql =======================
-- Phase 6: friends + async 1v1 battles.
-- Rule: the client never writes battles, results or XP, and never decides a winner. Every step is a
-- function below that checks who is calling, the battle's status and its 48 h expiry.
-- Battle sets earn NO per-rep training XP (finish_session refuses them): only the battle result
-- gives XP, and only once the battle is clean or cleared by a reviewer.

-- ---------- 1. Usernames (friend codes) and presence ----------
alter table public.profiles
  add column username text,
  add column last_seen_at timestamptz;

-- Lower-case letters, digits, _ ; 3..20. Adds 4 digits when the name is taken.
create function public.new_username(base text)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  stem text := left(lower(regexp_replace(coalesce(base, ''), '[^a-zA-Z0-9_]', '', 'g')), 16);
  u text;
  tries integer := 0;
begin
  if char_length(stem) < 3 then stem := 'player'; end if;
  u := stem;
  while exists (select 1 from public.profiles where username = u) loop
    tries := tries + 1;
    u := case when tries < 10 then stem || (1000 + floor(random() * 9000))::int
              else stem || left(md5(random()::text), 4) end;
  end loop;
  return u;
end;
$$;
revoke execute on function public.new_username(text) from public, anon, authenticated;

do $$
declare r record;
begin
  for r in select id, display_name from public.profiles where username is null order by created_at loop
    update public.profiles set username = public.new_username(r.display_name) where id = r.id;
  end loop;
end $$;

alter table public.profiles
  alter column username set not null,
  add constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,20}$'),
  add constraint profiles_username_key unique (username);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  name text := left(coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 40);
begin
  insert into public.profiles (id, display_name, avatar_url, username)
  values (new.id, name, left(new.raw_user_meta_data ->> 'avatar_url', 500), public.new_username(name));
  return new;
end;
$$;

-- Server time, so a wrong phone clock can't make someone look offline (or online forever).
create function public.touch_presence()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set last_seen_at = now() where id = auth.uid();
$$;
revoke execute on function public.touch_presence() from public, anon;
grant execute on function public.touch_presence() to authenticated;

-- Friend cards: still only name + avatar, plus `online` for accepted friends (null for anyone else).
-- A future last_seen_at (written by hand) never shows as online.
drop view public.profile_cards;
create view public.profile_cards with (security_barrier = true) as
  select p.id, p.display_name, p.avatar_url,
         case when public.is_friend((select auth.uid()), p.id)
              then coalesce(p.last_seen_at between now() - interval '5 minutes' and now() + interval '1 minute', false)
         end as online
  from public.profiles p
  where p.id = (select auth.uid())
     or exists (
       select 1 from public.friendships f
       where (f.user_id = (select auth.uid()) and f.friend_id = p.id)
          or (f.friend_id = (select auth.uid()) and f.user_id = p.id)
     );
revoke all on public.profile_cards from public, anon, authenticated;
grant select on public.profile_cards to authenticated;

-- ---------- 2. Friend requests: by username only, rate-limited ----------
-- Direct inserts are gone (they took a raw user id and had no limit). Accept = update status,
-- decline / remove = delete: those policies from the init migration stay.
revoke insert on public.friendships from anon, authenticated;
drop policy "friendship request" on public.friendships;

create function public.request_friend(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  them public.profiles;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into them from public.profiles where username = lower(trim(coalesce(p_username, '')));
  if not found or them.id = me then
    raise exception 'No player with that username' using errcode = 'P0002';
  end if;
  if (select count(*) from public.friendships where user_id = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Friend request limit reached (20 a day). Try again tomorrow.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.friendships where user_id = them.id and friend_id = me) then
    -- They already asked you: asking back means yes.
    update public.friendships set status = 'accepted' where user_id = them.id and friend_id = me;
  elsif not exists (select 1 from public.friendships where user_id = me and friend_id = them.id) then
    insert into public.friendships (user_id, friend_id) values (me, them.id);
  end if;
  return jsonb_build_object('id', them.id, 'display_name', them.display_name, 'avatar_url', them.avatar_url);
end;
$$;
revoke execute on function public.request_friend(text) from public, anon;
grant execute on function public.request_friend(text) to authenticated;

-- ---------- 3. Battle tables ----------
-- Each rep's time since the set started. Lets the server judge speed and rhythm itself.
alter table public.rep_events
  add column at_ms integer check (at_ms between 0 and 3600000);

alter table public.battles drop constraint battles_status_check;
alter table public.battles
  add constraint battles_status_check check (status in (
    'pending',   -- sent; the challenger has not uploaded their set yet
    'waiting',   -- challenger done; waiting for the opponent
    'accepted',  -- opponent accepted; their set is not uploaded yet
    'declined', 'expired',
    'done',      -- judged and XP given
    'flagged'    -- judged, but a set failed a sanity check: no XP until a reviewer clears it
  )),
  add constraint battles_duration_choice check (duration_s in (30, 60, 90)),
  add column expires_at timestamptz not null default now() + interval '48 hours',
  add column challenger_session uuid references public.workout_sessions (id) on delete set null,
  add column opponent_session uuid references public.workout_sessions (id) on delete set null,
  add column winner_id uuid references public.profiles (id) on delete set null,
  add column review jsonb not null default '[]'::jsonb check (jsonb_typeof(review) = 'array'),
  add column judged_at timestamptz;
create index on public.battles (challenger_id, created_at desc);

alter table public.battle_results
  add column depth real,                                            -- mean bottom angle of valid reps (degrees)
  add column xp_due integer not null default 0 check (xp_due >= 0); -- given once the battle is clean / cleared

-- Battles and results are written by the functions only.
drop policy "battles create" on public.battles;
drop policy "battles update" on public.battles;
drop policy "battle results write own" on public.battle_results;
revoke insert, update, delete on public.battles from anon, authenticated;
revoke insert, update, delete on public.battle_results from anon, authenticated;

-- Read: the two players, or someone who is friends with BOTH of them. A friend of only one player
-- can't see the other player's result.
drop policy "battles read" on public.battles;
create policy "battles read" on public.battles for select to authenticated
  using (
    (select auth.uid()) in (challenger_id, opponent_id)
    or (public.is_friend((select auth.uid()), challenger_id) and public.is_friend((select auth.uid()), opponent_id))
  );
drop policy "battle results read" on public.battle_results;
create policy "battle results read" on public.battle_results for select to authenticated
  using (exists (select 1 from public.battles b where b.id = battle_id));  -- = the battle is visible (its RLS applies)

-- ---------- 4. Shared helpers ----------
-- Flags object from the phone (packages/core/referee/integrity.ts IntegrityFlags). Known keys only.
create function public.check_flags(p_flags jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare k text; v jsonb;
begin
  p_flags := coalesce(p_flags, '{}'::jsonb);
  if jsonb_typeof(p_flags) <> 'object' or octet_length(p_flags::text) > 2048 then
    raise exception 'bad flags' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_flags) loop
    if k in ('out_of_frame', 'low_confidence', 'pose_jump') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 10000 then
        raise exception 'bad flag %', k using errcode = '22023';
      end if;
    elsif k = 'identical_timing' then
      if jsonb_typeof(v) <> 'boolean' then raise exception 'bad flag %', k using errcode = '22023'; end if;
    else
      raise exception 'unknown flag %', k using errcode = '22023';
    end if;
  end loop;
  return p_flags;
end;
$$;

-- Adds XP to one exercise rank (the only writer of ranks besides finish_session).
create function public.add_rank_xp(p_user uuid, p_exercise text, p_xp integer)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.ranks as rk (user_id, exercise_id, xp, tier, updated_at)
    values (p_user, p_exercise, p_xp, public.tier_for_xp(p_xp), now())
  on conflict (user_id, exercise_id) do update
    set xp = rk.xp + excluded.xp, tier = public.tier_for_xp(rk.xp + excluded.xp), updated_at = now();
$$;
revoke execute on function public.add_rank_xp(uuid, text, integer) from public, anon, authenticated;

-- Mirror of rank.ts rankFromXp().step: 0 (Bronze III) .. 17 (Legend I). Parity-tested.
create function public.rank_step(xp integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  with costs(cost, ord) as (values (250, 1), (350, 2), (600, 3), (900, 4), (1300, 5), (2000, 6)),
  steps as (
    select coalesce(sum(c.cost) over (order by c.ord, d.n rows between unbounded preceding and 1 preceding), 0) as start
    from costs c cross join (values (1), (2), (3)) as d(n)
  )
  select (count(*) - 1)::integer from steps where start <= greatest(coalesce(xp, 0), 0);
$$;

-- Mirror of rank.ts battleXp(): base 120 / 30, Elo-style swing of at most 20% by rank gap. Parity-tested.
create function public.battle_xp(winner_step integer, loser_step integer, out winner integer, out loser integer)
language sql
immutable
set search_path = ''
as $$
  with s as (
    select 2 * 0.2 * (0.5 - 1 / (1 + power(10::double precision, (loser_step - winner_step) / 6.0))) as swing
  )
  select floor(120 * (1 + swing) + 0.5)::integer, floor(30 * (1 - swing) + 0.5)::integer from s;  -- = Math.round
$$;

-- ---------- 5. finish_session: unchanged, except it refuses battle sets ----------
create or replace function public.finish_session(p_session_id uuid, p_flags jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_rep_xp constant numeric := 10;      -- rank.ts BASE_REP_XP
  min_rep_seconds constant numeric := 0.8; -- no human does a clean rep faster; caps scripted uploads
  s public.workout_sessions;
  elapsed numeric;
  max_reps integer;
  gained integer;
  credited integer;
  total integer;
begin
  p_flags := public.check_flags(p_flags);

  select * into s from public.workout_sessions
  where id = p_session_id and user_id = auth.uid()
  for update;
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
  if s.ended_at is not null then raise exception 'session already finished' using errcode = 'P0001'; end if;
  if exists (select 1 from public.battles where s.id in (challenger_session, opponent_session)) then
    raise exception 'battle sets are finished with submit_battle_set' using errcode = 'P0001';
  end if;

  elapsed := extract(epoch from (now() - s.started_at));
  max_reps := floor(elapsed / min_rep_seconds);

  select coalesce(round(sum(base_rep_xp * least(greatest(r.form_score, 0), 1))), 0), count(*)
    into gained, credited
  from (
    select form_score from public.rep_events
    where session_id = s.id and valid
    order by rep_no
    limit max_reps
  ) r;

  update public.workout_sessions
    set ended_at = now(), valid_reps = credited, xp = gained, integrity_flags = p_flags
    where id = s.id;
  perform public.add_rank_xp(s.user_id, s.exercise_id, gained);
  select xp into total from public.ranks where user_id = s.user_id and exercise_id = s.exercise_id;

  return jsonb_build_object(
    'xp_gained', gained,
    'valid_reps', credited,
    'capped', credited < (select count(*) from public.rep_events where session_id = s.id and valid),
    'exercise_xp', total,
    'tier', public.tier_for_xp(total)
  );
end;
$$;

-- ---------- 6. Battle flow ----------

commit;
