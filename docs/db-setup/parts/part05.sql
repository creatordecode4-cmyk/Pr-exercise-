-- PR Exercise database setup: PART 05 of 09 (from old chunk 02). Paste the WHOLE file, then Run.
-- Last line must be: commit;   Run parts in order, each once.
begin;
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
