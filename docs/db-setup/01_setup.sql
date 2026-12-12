-- PR Exercise database setup: chunk 01 of 04. Paste the WHOLE file into Supabase > SQL Editor, then Run.
-- Run the chunks in order (see README.md). One transaction: if anything fails, nothing from this chunk is saved.
-- Contains: 20261210000000_init.sql, 20261211000000_secure_xp.sql, 20261212000000_referee_flags.sql, 20261213000000_your_pace.sql
-- Generated from supabase/migrations by supabase/build-setup.ts. Do not edit by hand. No keys or secrets.
begin;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);

-- ======================= 20261210000000_init.sql =======================
-- PR Exercise: initial schema.
-- Security model:
--   * RLS on every table. Policies are for the `authenticated` role only; `anon` gets nothing.
--   * Users read/write only their own rows.
--   * Friends (accepted friendship, either direction) may READ each other's ranks and battle rows only.
-- Input limits mirror packages/core/profile.ts.

-- ---------- profiles ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 40),
  avatar_url text check (char_length(avatar_url) <= 500),
  goal text check (goal in ('lose_fat', 'build_muscle', 'get_fit')),
  level text check (level in ('beginner', 'intermediate', 'advanced')),
  weight_kg numeric(5, 1) check (weight_kg between 25 and 350),
  height_cm numeric(5, 1) check (height_cm between 100 and 250),
  age smallint check (age between 13 and 100),
  onboarded_at timestamptz,
  created_at timestamptz not null default now()
);

-- Create the profile row on sign-up (email or Google).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 40),
    left(new.raw_user_meta_data ->> 'avatar_url', 500)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- friendships ----------

create table public.friendships (
  user_id uuid not null references public.profiles (id) on delete cascade,   -- who asked
  friend_id uuid not null references public.profiles (id) on delete cascade, -- who was asked
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

-- ---------- helpers ----------

create or replace function public.is_friend(a uuid, b uuid)
returns boolean
language sql
stable
security definer -- reads friendships without tripping its own RLS (avoids policy recursion)
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.user_id = a and f.friend_id = b) or (f.user_id = b and f.friend_id = a))
  );
$$;

-- ---------- exercises (reference data, read-only for users) ----------

create table public.exercises (
  id text primary key,
  name text not null,
  muscle_group text not null check (muscle_group in ('Push', 'Pull', 'Legs', 'Core')),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  muscle text not null,
  unit text not null check (unit in ('reps', 'time'))
);

-- ---------- training ----------

create table public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  exercise_id text not null references public.exercises (id),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  valid_reps integer not null default 0 check (valid_reps >= 0),
  xp integer not null default 0 check (xp >= 0)
);
create index on public.workout_sessions (user_id, started_at desc);

create table public.rep_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.workout_sessions (id) on delete cascade,
  rep_no integer not null check (rep_no > 0),
  valid boolean not null,
  reason text check (char_length(reason) <= 200),
  form_score real not null check (form_score between 0 and 1),
  angles jsonb,
  created_at timestamptz not null default now(),
  unique (session_id, rep_no)
);

create table public.ranks (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  exercise_id text not null references public.exercises (id),
  xp integer not null default 0 check (xp >= 0),
  tier text not null default 'Bronze III',
  updated_at timestamptz not null default now(),
  primary key (user_id, exercise_id)
);

-- ---------- battles ----------

create table public.battles (
  id uuid primary key default gen_random_uuid(),
  challenger_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  opponent_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id text not null references public.exercises (id),
  duration_s integer not null default 60 check (duration_s between 10 and 600),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'done')),
  created_at timestamptz not null default now(),
  check (challenger_id <> opponent_id)
);
create index on public.battles (challenger_id);
create index on public.battles (opponent_id);

create table public.battle_results (
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  valid_reps integer not null check (valid_reps >= 0),
  form_score real check (form_score between 0 and 1),
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  created_at timestamptz not null default now(),
  primary key (battle_id, user_id)
);

-- ---------- transformation ----------

create table public.transformation_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  start_date date not null default current_date,
  days integer not null default 90 check (days between 1 and 365),
  goal_weight_kg numeric(5, 1) check (goal_weight_kg between 25 and 350),
  created_at timestamptz not null default now()
);

create table public.daily_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  plan_id uuid not null references public.transformation_plans (id) on delete cascade,
  day integer not null check (day > 0),
  title text not null check (char_length(title) <= 120),
  done boolean not null default false
);
create index on public.daily_tasks (plan_id, day);

-- ---------- food ----------

create table public.meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  label text not null check (label in ('breakfast', 'lunch', 'dinner', 'snack')),
  eaten_at timestamptz not null default now()
);
create index on public.meals (user_id, eaten_at desc);

create table public.meal_items (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references public.meals (id) on delete cascade,
  name text not null check (char_length(name) <= 80),
  grams numeric(6, 1) check (grams >= 0),
  kcal numeric(6, 1) not null check (kcal >= 0),
  protein_g numeric(5, 1) check (protein_g >= 0),
  carbs_g numeric(5, 1) check (carbs_g >= 0),
  fat_g numeric(5, 1) check (fat_g >= 0)
);

create table public.food_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  image_path text not null check (char_length(image_path) <= 500),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  result jsonb,
  meal_id uuid references public.meals (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------- row-level security ----------

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.exercises enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.rep_events enable row level security;
alter table public.ranks enable row level security;
alter table public.battles enable row level security;
alter table public.battle_results enable row level security;
alter table public.transformation_plans enable row level security;
alter table public.daily_tasks enable row level security;
alter table public.meals enable row level security;
alter table public.meal_items enable row level security;
alter table public.food_scans enable row level security;

-- profiles: own row only. Insert happens via the sign-up trigger, so no insert policy.
create policy "own profile read" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "own profile update" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- friendships: both sides see the row. Only the asker creates it (as pending);
-- only the asked side can accept it; either side can remove it.
create policy "friendship read" on public.friendships for select to authenticated
  using ((select auth.uid()) in (user_id, friend_id));
create policy "friendship request" on public.friendships for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending');
create policy "friendship accept" on public.friendships for update to authenticated
  using (friend_id = (select auth.uid())) with check (friend_id = (select auth.uid()));
create policy "friendship remove" on public.friendships for delete to authenticated
  using ((select auth.uid()) in (user_id, friend_id));

-- exercises: everyone signed in can read, nobody can write (service role / migrations only).
create policy "exercises read" on public.exercises for select to authenticated using (true);

-- Plain "own rows" tables.
create policy "own rows" on public.workout_sessions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.transformation_plans for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.meals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.food_scans for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.daily_tasks for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.transformation_plans p where p.id = plan_id and p.user_id = (select auth.uid()))
  );

-- Child rows: owned through their parent.
create policy "own rows via session" on public.rep_events for all to authenticated
  using (exists (select 1 from public.workout_sessions s where s.id = session_id and s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workout_sessions s where s.id = session_id and s.user_id = (select auth.uid())));
create policy "own rows via meal" on public.meal_items for all to authenticated
  using (exists (select 1 from public.meals m where m.id = meal_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.meals m where m.id = meal_id and m.user_id = (select auth.uid())));

-- ranks: own read/write, friends read.
create policy "ranks read own or friend" on public.ranks for select to authenticated
  using (user_id = (select auth.uid()) or public.is_friend((select auth.uid()), user_id));
create policy "ranks write own" on public.ranks for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "ranks update own" on public.ranks for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- battles: players and their friends read. Only challenge a friend. Players update (accept/finish).
create policy "battles read" on public.battles for select to authenticated
  using (
    (select auth.uid()) in (challenger_id, opponent_id)
    or public.is_friend((select auth.uid()), challenger_id)
    or public.is_friend((select auth.uid()), opponent_id)
  );
create policy "battles create" on public.battles for insert to authenticated
  with check (challenger_id = (select auth.uid()) and status = 'pending' and public.is_friend(challenger_id, opponent_id));
create policy "battles update" on public.battles for update to authenticated
  using ((select auth.uid()) in (challenger_id, opponent_id))
  with check ((select auth.uid()) in (challenger_id, opponent_id));

-- Column lock: the update policies above check WHO may update, not WHICH columns.
-- Without this, the asked side could rewrite user_id to any account and mark it accepted,
-- or a player could swap the opponent of a battle. Only `status` may change.
revoke update on public.friendships from anon, authenticated;
grant update (status) on public.friendships to authenticated;
revoke update on public.battles from anon, authenticated;
grant update (status) on public.battles to authenticated;

-- battle_results: each player writes only their own result, only for a battle they are in.
create policy "battle results read" on public.battle_results for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_friend((select auth.uid()), user_id)
    or exists (select 1 from public.battles b where b.id = battle_id and (select auth.uid()) in (b.challenger_id, b.opponent_id))
  );
create policy "battle results write own" on public.battle_results for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.battles b where b.id = battle_id and (select auth.uid()) in (b.challenger_id, b.opponent_id))
  );

-- ---------- seed ----------

insert into public.exercises (id, name, muscle_group, difficulty, muscle, unit) values
  ('pushup', 'Push-up', 'Push', 'Medium', 'chest', 'reps'),
  ('diamond_pushup', 'Diamond push-up', 'Push', 'Hard', 'triceps', 'reps'),
  ('pullup', 'Pull-up', 'Pull', 'Hard', 'back', 'reps'),
  ('squat', 'Squat', 'Legs', 'Easy', 'quads', 'reps'),
  ('plank', 'Plank', 'Core', 'Medium', 'core', 'time'),
  ('reverse_lunge', 'Reverse lunge', 'Legs', 'Medium', 'glutes', 'reps')
on conflict (id) do nothing;
insert into supabase_migrations.schema_migrations (version, name) values ('20261210000000', 'init');

-- ======================= 20261211000000_secure_xp.sql =======================
-- Phase 3: XP is computed on the server only.
-- The client may: start a session (exercise only), upload its rep_events while the session is open,
-- then call finish_session(). The server computes XP from rep_events and updates ranks.
-- Mirrors packages/core/rank.ts (BASE_REP_XP, tier table). supabase/tests checks the two stay equal.

-- ---------- 1. No direct XP writes ----------

drop policy "ranks write own" on public.ranks;
drop policy "ranks update own" on public.ranks;
revoke insert, update, delete on public.ranks from anon, authenticated;

-- Sessions: client chooses only the exercise. started_at is server time (no backdating),
-- xp / valid_reps / ended_at are set by finish_session() only.
revoke insert, update on public.workout_sessions from anon, authenticated;
grant insert (id, exercise_id) on public.workout_sessions to authenticated;

-- Rep events: insert-only, own open session only. No edits after the fact.
drop policy "own rows via session" on public.rep_events;
revoke update, delete on public.rep_events from anon, authenticated;
create policy "read own reps" on public.rep_events for select to authenticated
  using (exists (select 1 from public.workout_sessions s where s.id = session_id and s.user_id = (select auth.uid())));
create policy "add reps to own open session" on public.rep_events for insert to authenticated
  with check (exists (
    select 1 from public.workout_sessions s
    where s.id = session_id and s.user_id = (select auth.uid()) and s.ended_at is null
  ));

-- Battle XP is awarded by the server (battle phase). Client may not set xp_awarded.
revoke insert on public.battle_results from anon, authenticated;
grant insert (battle_id, user_id, valid_reps, form_score) on public.battle_results to authenticated;

-- ---------- 2. is_friend: only about the caller ----------
-- Before: any signed-in user could ask "are X and Y friends?" for any two ids.
-- Now it answers false unless `a` is the caller. Service role / SQL editor (auth.uid() null) get false too.

create or replace function public.is_friend(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select a = (select auth.uid()) and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.user_id = a and f.friend_id = b) or (f.user_id = b and f.friend_id = a))
  );
$$;
revoke execute on function public.is_friend(uuid, uuid) from public, anon;
grant execute on function public.is_friend(uuid, uuid) to authenticated;

-- ---------- 3. Rank maths in SQL (mirror of rank.ts) ----------

create or replace function public.tier_for_xp(xp integer)
returns text
language sql
immutable
set search_path = ''
as $$
  with costs(tier, cost, ord) as (
    values ('Bronze', 250, 1), ('Silver', 350, 2), ('Gold', 600, 3),
           ('Platinum', 900, 4), ('Diamond', 1300, 5), ('Legend', 2000, 6)
  ),
  steps as (
    select c.tier || ' ' || d.division as label,
           coalesce(sum(c.cost) over (order by c.ord, d.n rows between unbounded preceding and 1 preceding), 0) as start
    from costs c
    cross join (values (1, 'III'), (2, 'II'), (3, 'I')) as d(n, division)
  )
  select label from steps where start <= greatest(coalesce(xp, 0), 0) order by start desc limit 1;
$$;

-- ---------- 4. finish_session: the only way XP is earned from training ----------

create or replace function public.finish_session(p_session_id uuid)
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
  -- Lock the row: two parallel calls cannot both credit the same session.
  select * into s from public.workout_sessions
  where id = p_session_id and user_id = auth.uid()
  for update;
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
  if s.ended_at is not null then raise exception 'session already finished' using errcode = 'P0001'; end if;

  elapsed := extract(epoch from (now() - s.started_at));
  max_reps := floor(elapsed / min_rep_seconds);

  -- Only the first max_reps valid reps (by rep_no) can earn XP.
  select coalesce(round(sum(base_rep_xp * least(greatest(r.form_score, 0), 1))), 0), count(*)
    into gained, credited
  from (
    select form_score from public.rep_events
    where session_id = s.id and valid
    order by rep_no
    limit max_reps
  ) r;

  update public.workout_sessions
    set ended_at = now(), valid_reps = credited, xp = gained
    where id = s.id;

  insert into public.ranks as rk (user_id, exercise_id, xp, tier, updated_at)
    values (s.user_id, s.exercise_id, gained, public.tier_for_xp(gained), now())
  on conflict (user_id, exercise_id) do update
    set xp = rk.xp + excluded.xp,
        tier = public.tier_for_xp(rk.xp + excluded.xp),
        updated_at = now()
  returning rk.xp into total;

  return jsonb_build_object(
    'xp_gained', gained,
    'valid_reps', credited,
    'capped', credited < (select count(*) from public.rep_events where session_id = s.id and valid),
    'exercise_xp', total,
    'tier', public.tier_for_xp(total)
  );
end;
$$;
revoke execute on function public.finish_session(uuid) from public, anon;
grant execute on function public.finish_session(uuid) to authenticated;

-- ---------- 5. Friend cards: name + avatar only ----------
-- Owner-rights view (bypasses profiles RLS) with its own filter: yourself, accepted friends,
-- and anyone with a pending request to/from you (so you can see who asked).
-- Never exposes weight, height, age, goal.

create view public.profile_cards with (security_barrier = true) as
  select p.id, p.display_name, p.avatar_url
  from public.profiles p
  where p.id = (select auth.uid())
     or exists (
       select 1 from public.friendships f
       where (f.user_id = (select auth.uid()) and f.friend_id = p.id)
          or (f.friend_id = (select auth.uid()) and f.user_id = p.id)
     );
revoke all on public.profile_cards from public, anon, authenticated;
grant select on public.profile_cards to authenticated;
insert into supabase_migrations.schema_migrations (version, name) values ('20261211000000', 'secure_xp');

-- ======================= 20261212000000_referee_flags.sql =======================
-- Phase 4: the camera referee reports anti-cheat flags with each set.
-- Flags come from the phone, so they are information for review, not proof: a modified app can
-- simply not send them. XP still comes only from finish_session().

-- ---------- 1. Bound what a client can upload ----------
-- angles had no size limit and rep_no no ceiling: one session could carry unbounded data.
alter table public.rep_events
  add constraint rep_events_angles_small check (angles is null or octet_length(angles::text) <= 1024),
  add constraint rep_events_rep_no_max check (rep_no <= 1000);

-- ---------- 2. Store the set's flags ----------
alter table public.workout_sessions
  add column integrity_flags jsonb not null default '{}'::jsonb;

-- ---------- 3. finish_session(id, flags) ----------
drop function public.finish_session(uuid);

create function public.finish_session(p_session_id uuid, p_flags jsonb default '{}'::jsonb)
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
  k text;
  v jsonb;
begin
  -- Flags: an object of known keys only (packages/core/referee/integrity.ts IntegrityFlags).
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

  -- Lock the row: two parallel calls cannot both credit the same session.
  select * into s from public.workout_sessions
  where id = p_session_id and user_id = auth.uid()
  for update;
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
  if s.ended_at is not null then raise exception 'session already finished' using errcode = 'P0001'; end if;

  elapsed := extract(epoch from (now() - s.started_at));
  max_reps := floor(elapsed / min_rep_seconds);

  -- Only the first max_reps valid reps (by rep_no) can earn XP.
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

  insert into public.ranks as rk (user_id, exercise_id, xp, tier, updated_at)
    values (s.user_id, s.exercise_id, gained, public.tier_for_xp(gained), now())
  on conflict (user_id, exercise_id) do update
    set xp = rk.xp + excluded.xp,
        tier = public.tier_for_xp(rk.xp + excluded.xp),
        updated_at = now()
  returning rk.xp into total;

  return jsonb_build_object(
    'xp_gained', gained,
    'valid_reps', credited,
    'capped', credited < (select count(*) from public.rep_events where session_id = s.id and valid),
    'exercise_xp', total,
    'tier', public.tier_for_xp(total)
  );
end;
$$;
revoke execute on function public.finish_session(uuid, jsonb) from public, anon;
grant execute on function public.finish_session(uuid, jsonb) to authenticated;
insert into supabase_migrations.schema_migrations (version, name) values ('20261212000000', 'referee_flags');

-- ======================= 20261213000000_your_pace.sql =======================
-- Phase 5: "Your Pace". No fixed-length plan anywhere: the plan is THIS week only, adapted weekly.
-- Reuses the existing tables: transformation_plans = the plan state (one row per user),
-- daily_tasks = this week's planned training days (one row per date). Logic: packages/core/plan.ts.
-- These rows are personal (no XP, no ranking), so the owner writes them; shapes are still checked here.

-- ---------- 1. transformation_plans: plan state, not a 90-day calendar ----------
alter table public.transformation_plans drop column days;
alter table public.transformation_plans
  add constraint transformation_plans_one_per_user unique (user_id),
  add column pace text not null default 'steady' check (pace in ('slow', 'steady', 'fast')),
  add column equipment text[] not null default '{}' check (equipment <@ array['pullup_bar']::text[]),
  add column stage smallint not null default 0 check (stage between 0 and 4),
  -- per-exercise target per set, e.g. {"pushup": 7.5}
  add column loads jsonb not null default '{}'::jsonb
    check (jsonb_typeof(loads) = 'object' and octet_length(loads::text) <= 1024),
  add column baseline_done boolean not null default false,
  add column active_weeks integer not null default 0 check (active_weeks >= 0),
  add column since_test integer not null default 0 check (since_test >= 0),
  add column missed_run integer not null default 0 check (missed_run >= 0),
  -- Monday of the week the current plan is for; the app rolls over when a new week starts
  add column week_start date,
  add column last_verdict text check (last_verdict in ('easy', 'hard', 'missed', 'paused')),
  -- [{"from": "2026-12-01", "to": "2026-12-05" | null}], null "to" = paused now
  add column pauses jsonb not null default '[]'::jsonb
    check (jsonb_typeof(pauses) = 'array' and octet_length(pauses::text) <= 4096);

-- ---------- 2. daily_tasks: planned days by date, not "day N" ----------
alter table public.daily_tasks add column on_date date;
update public.daily_tasks t set on_date = p.start_date + (t.day - 1)
  from public.transformation_plans p where p.id = t.plan_id;
alter table public.daily_tasks
  alter column on_date set not null,
  drop column day,
  add column kind text not null default 'train' check (kind in ('train', 'test')),
  -- [{"exerciseId": "squat", "sets": 3, "target": 12, "unit": "reps"}]
  add column tasks jsonb not null default '[]'::jsonb
    check (jsonb_typeof(tasks) = 'array' and jsonb_array_length(tasks) <= 12 and octet_length(tasks::text) <= 4096),
  add constraint daily_tasks_one_per_date unique (plan_id, on_date);
drop index if exists public.daily_tasks_plan_id_day_idx;

-- ---------- 3. profiles: sex, only for the calorie estimate ----------
alter table public.profiles
  add column sex text check (sex in ('male', 'female', 'unspecified'));

-- ---------- 4. workout_sessions.form_avg: needed for weekly adaptation ----------
-- Set when finish_session() closes the session (clients cannot update sessions themselves).
alter table public.workout_sessions
  add column form_avg real check (form_avg between 0 and 1);

create function public.set_session_form_avg()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.ended_at is not null and old.ended_at is null then
    select avg(r.form_score) into new.form_avg
    from public.rep_events r where r.session_id = new.id and r.valid;
  end if;
  return new;
end;
$$;
create trigger session_form_avg before update of ended_at on public.workout_sessions
  for each row execute function public.set_session_form_avg();
insert into supabase_migrations.schema_migrations (version, name) values ('20261213000000', 'your_pace');

commit;
