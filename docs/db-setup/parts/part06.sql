-- PR Exercise database setup: PART 06 of 09 (from old chunk 03). Paste the WHOLE file, then Run.
-- Last line must be: commit;   Run parts in order, each once.
begin;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);

-- ======================= 20261215000000_food.sql =======================
-- Phase 7: food photo scan + meal logging.
-- food_scans rows are written only by the food-scan edge function (service role), so the app
-- cannot fake a scan or delete rows to reset its rate limit. Meals are logged through log_meal().

-- ---------- food_scans ----------

-- The photo is stored only when the user opts in; otherwise image_path stays null.
alter table public.food_scans alter column image_path drop not null;
create index on public.food_scans (user_id, created_at desc);

drop policy "own rows" on public.food_scans;
revoke insert, update, delete on public.food_scans from anon, authenticated;
create policy "own scans read" on public.food_scans for select to authenticated
  using (user_id = (select auth.uid()));

/** Per-user scan limits. Failed scans count too: the expensive part is the model call. */
create or replace function public.claim_food_scan(p_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  scan uuid;
begin
  if p_user is null then raise exception 'no user'; end if;
  -- One claim at a time per user, so two parallel requests can't both slip under the limit.
  perform pg_advisory_xact_lock(hashtext('food_scan:' || p_user::text));
  if (select count(*) from public.food_scans
      where user_id = p_user and created_at > now() - interval '1 minute') >= 3
     or (select count(*) from public.food_scans
      where user_id = p_user and created_at > now() - interval '1 day') >= 30 then
    raise exception 'rate_limited';
  end if;
  insert into public.food_scans (user_id, status) values (p_user, 'pending') returning id into scan;
  return scan;
end $$;
revoke all on function public.claim_food_scan(uuid) from public, anon, authenticated;
grant execute on function public.claim_food_scan(uuid) to service_role;

-- ---------- meals ----------

/**
 * Logs one meal with its items in a single transaction. Optionally links the scan it came from.
 * Security definer so the app needs no write access to food_scans; every row is pinned to auth.uid().
 */
create or replace function public.log_meal(p_label text, p_items jsonb, p_scan uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  meal uuid;
  it jsonb;
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_label not in ('breakfast', 'lunch', 'dinner', 'snack') then raise exception 'bad label'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'between 1 and 30 items';
  end if;
  if p_scan is not null and not exists (
    select 1 from public.food_scans where id = p_scan and user_id = me and meal_id is null
  ) then
    raise exception 'scan not found';
  end if;

  insert into public.meals (user_id, label) values (me, p_label) returning id into meal;
  for it in select * from jsonb_array_elements(p_items) loop
    -- Column checks (length, >= 0, numeric precision) reject bad values and roll back the whole meal.
    insert into public.meal_items (meal_id, name, grams, kcal, protein_g, carbs_g, fat_g)
    values (meal, it->>'name', (it->>'grams')::numeric, (it->>'kcal')::numeric,
            (it->>'protein_g')::numeric, (it->>'carbs_g')::numeric, (it->>'fat_g')::numeric);
  end loop;
  if p_scan is not null then
    update public.food_scans set meal_id = meal where id = p_scan;
  end if;
  return meal;
end $$;
revoke all on function public.log_meal(text, jsonb, uuid) from public, anon;
grant execute on function public.log_meal(text, jsonb, uuid) to authenticated;

-- ---------- photo storage (opt-in only) ----------

-- Private bucket; the edge function writes `<user id>/<scan id>.<ext>`, the owner can read and delete.
-- Guarded so the plain-Postgres test database (no storage schema) can still run this migration.
do $do$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('food-photos', 'food-photos', false)
      on conflict (id) do nothing;
    execute $p$create policy "own food photos read" on storage.objects for select to authenticated
      using (bucket_id = 'food-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "own food photos delete" on storage.objects for delete to authenticated
      using (bucket_id = 'food-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  end if;
end
$do$;
insert into supabase_migrations.schema_migrations (version, name) values ('20261215000000', 'food');

-- ======================= 20261216000000_replay.sql =======================
-- Phase 8A: rep timing for the desktop battle replay.
-- rep_events RLS keeps each player's reps private. This function shares them only between the two players:
-- your own reps always, your opponent's only once the battle is judged (so nobody can study the
-- challenger's rhythm before playing). Angles are left out: the replay doesn't need them.
create or replace function public.battle_replay(p_battle uuid)
returns table (user_id uuid, rep_no integer, valid boolean, reason text, form_score real, at_ms integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b public.battles;
begin
  select * into b from public.battles where id = p_battle;
  if b.id is null or me is null or me not in (b.challenger_id, b.opponent_id) then
    raise exception 'battle not found';
  end if;
  return query
    select s.user_id, r.rep_no, r.valid, r.reason, r.form_score, r.at_ms
    from public.rep_events r
    join public.workout_sessions s on s.id = r.session_id
    where s.id in (b.challenger_session, b.opponent_session)
      and (s.user_id = me or b.status in ('done', 'flagged'))
    order by s.user_id, r.rep_no;
end $$;
revoke all on function public.battle_replay(uuid) from public, anon;
grant execute on function public.battle_replay(uuid) to authenticated;
insert into supabase_migrations.schema_migrations (version, name) values ('20261216000000', 'replay');

-- ======================= 20261217000000_live.sql =======================
-- Phase 8B: live 1v1 battles over Supabase Realtime.
-- Realtime carries only a PREVIEW (small rep events between the two phones). The server stays the judge:
-- reps are stored in rep_events through a time-window check, and judge_battle() decides winner and XP as before.
-- Flow: send_live_challenge -> respond_challenge(accept) -> live_ready (both) -> server sets starts_at
-- -> both sets run -> submit_live_set (both) -> judged. A player who never submits = 'left' (settle_live_battle).

-- ---------- 1. Columns and statuses ----------
alter table public.battles
  add column mode text not null default 'async' check (mode in ('async', 'live')),
  add column ready_challenger boolean not null default false,
  add column ready_opponent boolean not null default false,
  add column starts_at timestamptz,                -- server time the set starts (after the 3-2-1 countdown)
  add column left_id uuid references public.profiles (id) on delete set null;
alter table public.battles drop constraint battles_status_check;
alter table public.battles
  add constraint battles_status_check check (status in (
    'pending', 'waiting', 'accepted', 'declined', 'expired', 'done', 'flagged',
    'live',  -- both ready: starts_at is set, the sets are running or being uploaded
    'left'   -- a live battle where one player never submitted: no winner, no XP for anyone
  ));
create index battles_live_challenger_session on public.battles (challenger_session) where mode = 'live';
create index battles_live_opponent_session on public.battles (opponent_session) where mode = 'live';

-- Timing constants (mirrored in packages/core/live.ts, which the phone uses for display only).
--   countdown: starts_at = moment both are ready + 4 s (1 s for the signal to reach both phones, then 3-2-1)
--   reconnect: a rep may still arrive up to 15 s after the set ends (buffered during a short drop)
--   leave:     a player who hasn't submitted 60 s after the set ended has left
create function public.live_rules(out countdown interval, out reconnect interval, out leave interval)
language sql immutable set search_path = ''
as $$ select interval '4 seconds', interval '15 seconds', interval '60 seconds' $$;

-- ---------- 2. Server clock for the phones' offset estimate ----------
create function public.server_now()
returns timestamptz
language sql volatile set search_path = ''
as $$ select clock_timestamp() $$;

-- ---------- 3. Async-only functions refuse live battles ----------
create or replace function public.start_battle_set(p_battle uuid)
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
  if b.mode = 'live' then raise exception 'Live battles use live_ready and submit_live_set' using errcode = 'P0001'; end if;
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

create or replace function public.submit_battle_set(p_battle uuid, p_flags jsonb default '{}'::jsonb)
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
  if b.mode = 'live' then raise exception 'Live battles use live_ready and submit_live_set' using errcode = 'P0001'; end if;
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

create or replace function public.respond_challenge(p_battle uuid, p_accept boolean)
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
  -- Live: accept straight away (both play at once). Async: only once the challenger has played.
  if p_accept and b.mode = 'live' and b.status <> 'pending' then
    raise exception 'This live challenge is no longer open' using errcode = 'P0001';
  end if;
  if p_accept and b.mode = 'async' and b.status <> 'waiting' then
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

commit;
