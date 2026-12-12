-- PR Exercise database setup: PART 02 of 09 (from old chunk 01). Paste the WHOLE file, then Run.
-- Last line must be: commit;   Run parts in order, each once.
begin;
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

commit;
