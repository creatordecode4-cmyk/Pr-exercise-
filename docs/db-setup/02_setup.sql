-- PR Exercise database setup: chunk 02 of 04. Paste the WHOLE file into Supabase > SQL Editor, then Run.
-- Run the chunks in order (see README.md). One transaction: if anything fails, nothing from this chunk is saved.
-- Contains: 20261214000000_battles.sql
-- Generated from supabase/migrations by supabase/build-setup.ts. Do not edit by hand. No keys or secrets.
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

create function public.send_challenge(p_opponent uuid, p_exercise text, p_duration integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  id uuid;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if not public.is_friend(me, p_opponent) then
    raise exception 'You can only challenge friends' using errcode = '42501';
  end if;
  if p_duration is null or p_duration not in (30, 60, 90) then
    raise exception 'Duration must be 30, 60 or 90 seconds' using errcode = '22023';
  end if;
  -- Rate limit. Revisit the number once real players exist.
  if (select count(*) from public.battles where challenger_id = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Challenge limit reached (10 a day). Try again tomorrow.' using errcode = 'P0001';
  end if;
  insert into public.battles (challenger_id, opponent_id, exercise_id, duration_s)
    values (me, p_opponent, p_exercise, p_duration)
    returning battles.id into id;
  return id;
end;
$$;

create function public.respond_challenge(p_battle uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare b public.battles;
begin
  select * into b from public.battles where id = p_battle and opponent_id = auth.uid() for update;
  if not found then raise exception 'battle not found' using errcode = 'P0002'; end if;
  if now() >= b.expires_at then raise exception 'This challenge expired' using errcode = 'P0001'; end if;
  if p_accept and b.status <> 'waiting' then
    raise exception 'Wait until your friend has done their set' using errcode = 'P0001';
  end if;
  if not p_accept and b.status not in ('pending', 'waiting') then
    raise exception 'This challenge can no longer be declined' using errcode = 'P0001';
  end if;
  update public.battles set status = case when p_accept then 'accepted' else 'declined' end where id = b.id
    returning status into b.status;
  return b.status;
end;
$$;

-- Opens (or re-opens after a crash) the caller's set for this battle. Server time starts here.
create function public.start_battle_set(p_battle uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  b public.battles;
  sid uuid;
begin
  select * into b from public.battles where id = p_battle and me in (challenger_id, opponent_id) for update;
  if not found then raise exception 'battle not found' using errcode = 'P0002'; end if;
  if now() >= b.expires_at then raise exception 'This challenge expired' using errcode = 'P0001'; end if;
  if me = b.challenger_id and b.status <> 'pending' or me = b.opponent_id and b.status <> 'accepted' then
    raise exception 'Not your turn in this battle' using errcode = 'P0001';
  end if;
  sid := case when me = b.challenger_id then b.challenger_session else b.opponent_session end;
  if sid is null then
    insert into public.workout_sessions (user_id, exercise_id) values (me, b.exercise_id) returning id into sid;
    if me = b.challenger_id then update public.battles set challenger_session = sid where id = b.id;
    else update public.battles set opponent_session = sid where id = b.id; end if;
  end if;
  return sid;
end;
$$;

-- Server-side sanity checks on one battle set. Returns plain reasons; empty = looks human.
-- Thresholds are first guesses (same spirit as referee/integrity.ts): revisit with real recordings.
create function public.battle_sanity(p_session uuid, p_duration integer, p_elapsed numeric, p_flags jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  reasons text[] := '{}';
  n_valid integer;
  min_gap integer;
  gaps integer;
  spread double precision;
begin
  select count(*) into n_valid from public.rep_events where session_id = p_session and valid;
  select min(gap), count(gap), stddev_pop(gap) / nullif(avg(gap), 0)
    into min_gap, gaps, spread
  from (
    select at_ms - lag(at_ms) over (order by rep_no) as gap
    from public.rep_events where session_id = p_session and valid
  ) g where gap is not null;

  if exists (select 1 from public.rep_events where session_id = p_session and at_ms is null) then
    reasons := array_append(reasons, 'Rep timing missing');
  end if;
  if n_valid > p_duration / 0.8 or min_gap < 400 then  -- 0.8 s per rep, as finish_session
    reasons := array_append(reasons, 'Reps faster than humanly possible');
  end if;
  if gaps >= 4 and spread < 0.02 or coalesce((p_flags ->> 'identical_timing')::boolean, false) then
    reasons := array_append(reasons, 'Every rep took exactly the same time');
  end if;
  if coalesce((p_flags ->> 'pose_jump')::numeric, 0) > 0 then
    reasons := array_append(reasons, 'Tracking jumped during the set');
  end if;
  -- Joint angles are 0..180 degrees, ratios are small, and a rep's bottom can't be above its top.
  if exists (
    select 1 from public.rep_events r, jsonb_each(r.angles) e
    where r.session_id = p_session and r.valid and jsonb_typeof(e.value) = 'number'
      and (abs((e.value #>> '{}')::numeric) > 1000
           or (e.key like '%\_min' or e.key like '%\_top') and (e.value #>> '{}')::numeric not between 0 and 180
           or e.key like '%\_min' and (r.angles ->> (left(e.key, -4) || '_top'))::numeric < (e.value #>> '{}')::numeric)
  ) then
    reasons := array_append(reasons, 'Impossible joint angles');
  end if;
  if p_elapsed < p_duration - 2 then
    reasons := array_append(reasons, 'Set ended before the time was up');
  elsif p_elapsed > p_duration + 600 then
    reasons := array_append(reasons, 'Set took too long to upload');
  end if;
  return reasons;
end;
$$;
revoke execute on function public.battle_sanity(uuid, integer, numeric, jsonb) from public, anon, authenticated;

-- Decides the battle once both sets are in. Internal: called by submit_battle_set only.
create function public.judge_battle(p_battle uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.battles;
  a public.workout_sessions;
  o public.workout_sessions;
  winner uuid;
  loser uuid;
  x record;
  flagged boolean;
begin
  select * into b from public.battles where id = p_battle for update;
  select * into a from public.workout_sessions where id = b.challenger_session;
  select * into o from public.workout_sessions where id = b.opponent_session;
  if a.ended_at is null or o.ended_at is null then return; end if;

  -- Valid reps first; form score breaks a tie; equal on both = draw.
  if a.valid_reps <> o.valid_reps then
    winner := case when a.valid_reps > o.valid_reps then a.user_id else o.user_id end;
  elsif a.valid_reps > 0 and coalesce(a.form_avg, 0) <> coalesce(o.form_avg, 0) then
    winner := case when coalesce(a.form_avg, 0) > coalesce(o.form_avg, 0) then a.user_id else o.user_id end;
  end if;
  loser := case winner when a.user_id then o.user_id when o.user_id then a.user_id end;

  insert into public.battle_results (battle_id, user_id, valid_reps, form_score, depth, xp_due)
  select b.id, s.user_id, s.valid_reps, s.form_avg,
         (select avg((e.value #>> '{}')::numeric) from public.rep_events r, jsonb_each(r.angles) e
           where r.session_id = s.id and r.valid and e.key like '%\_min' and jsonb_typeof(e.value) = 'number'),
         0
  from public.workout_sessions s where s.id in (a.id, o.id);

  if winner is not null then
    select * into x from public.battle_xp(
      public.rank_step((select xp from public.ranks where user_id = winner and exercise_id = b.exercise_id)),
      public.rank_step((select xp from public.ranks where user_id = loser and exercise_id = b.exercise_id)));
    update public.battle_results set xp_due = x.winner where battle_id = b.id and user_id = winner;
    -- A loser who did nothing earns nothing (no XP for accepting and walking away).
    update public.battle_results set xp_due = x.loser where battle_id = b.id and user_id = loser and valid_reps > 0;
  else
    -- Draw: both get the base loser XP, if they did any valid rep.
    update public.battle_results set xp_due = 30 where battle_id = b.id and valid_reps > 0;
  end if;

  flagged := jsonb_array_length(b.review) > 0;
  update public.battles
    set winner_id = winner, judged_at = now(), status = case when flagged then 'flagged' else 'done' end
    where id = b.id;
  if not flagged then perform public.release_battle_xp(b.id); end if;
end;
$$;

-- Moves xp_due into ranks. Internal; also what a reviewer runs (via clear_battle) on a flagged battle.
create function public.release_battle_xp(p_battle uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r record; ex text;
begin
  select exercise_id into ex from public.battles where id = p_battle;
  for r in select * from public.battle_results where battle_id = p_battle and xp_awarded = 0 and xp_due > 0 loop
    perform public.add_rank_xp(r.user_id, ex, r.xp_due);
    update public.battle_results set xp_awarded = r.xp_due where battle_id = p_battle and user_id = r.user_id;
  end loop;
end;
$$;

-- Uploads are done: closes the caller's set, runs the sanity checks, and judges when both are in.
create function public.submit_battle_set(p_battle uuid, p_flags jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  b public.battles;
  s public.workout_sessions;
  elapsed numeric;
  credited integer;
  reasons text[];
begin
  p_flags := public.check_flags(p_flags);
  select * into b from public.battles where id = p_battle and me in (challenger_id, opponent_id) for update;
  if not found then raise exception 'battle not found' using errcode = 'P0002'; end if;
  select * into s from public.workout_sessions
    where id = case when me = b.challenger_id then b.challenger_session else b.opponent_session end
    for update;
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
  if s.ended_at is not null then raise exception 'session already finished' using errcode = 'P0001'; end if;

  elapsed := extract(epoch from (now() - s.started_at));
  -- Count only reps inside the time limit and no faster than 0.8 s each (as finish_session).
  select count(*) into credited from (
    select 1 from public.rep_events
    where session_id = s.id and valid and coalesce(at_ms, 0) <= b.duration_s * 1000 + 1000
    order by rep_no
    limit floor(least(elapsed, b.duration_s) / 0.8)::integer
  ) r;
  update public.workout_sessions set ended_at = now(), valid_reps = credited, xp = 0, integrity_flags = p_flags
    where id = s.id;

  reasons := public.battle_sanity(s.id, b.duration_s, elapsed, p_flags);
  update public.battles
    set review = review || coalesce((select jsonb_agg(jsonb_build_object('user_id', me, 'reason', x)) from unnest(reasons) x), '[]'),
        status = case when me = b.challenger_id then 'waiting' else status end
    where id = b.id;
  if me = b.opponent_id then perform public.judge_battle(b.id); end if;

  select status into b.status from public.battles where id = b.id;
  return jsonb_build_object('status', b.status, 'valid_reps', credited, 'review', to_jsonb(reasons));
end;
$$;

-- For a human reviewer (SQL editor / service role only): the flagged sets look fine, give the XP.
create function public.clear_battle(p_battle uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.battles set status = 'done' where id = p_battle and status = 'flagged';
  if not found then raise exception 'not a flagged battle' using errcode = 'P0002'; end if;
  perform public.release_battle_xp(p_battle);
end;
$$;

revoke execute on function public.judge_battle(uuid), public.release_battle_xp(uuid), public.clear_battle(uuid)
  from public, anon, authenticated;
revoke execute on function public.send_challenge(uuid, text, integer), public.respond_challenge(uuid, boolean),
  public.start_battle_set(uuid), public.submit_battle_set(uuid, jsonb) from public, anon;
grant execute on function public.send_challenge(uuid, text, integer), public.respond_challenge(uuid, boolean),
  public.start_battle_set(uuid), public.submit_battle_set(uuid, jsonb) to authenticated;
insert into supabase_migrations.schema_migrations (version, name) values ('20261214000000', 'battles');

commit;
