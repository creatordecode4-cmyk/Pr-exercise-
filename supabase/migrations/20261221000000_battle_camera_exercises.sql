-- PR B: every 1v1 battle is a ranked, camera-verified match, for 4 exercises only.
-- NOT applied by the PR that adds it; the owner applies it. Untested against a real database.
--
-- Each function below is a faithful copy of its CURRENT body (the migration that last defined it is named), with
-- only the marked additions. Signatures, SECURITY DEFINER, search_path and grants are unchanged (CREATE OR REPLACE
-- keeps existing grants; the original grant/revoke lines are repeated as they were). No table, column or row changes:
-- old battles with other exercises stay readable (history, battle_replay) and playable to the end.

-- ---------- 1. send_challenge (last defined: 20261214000000_battles.sql) ----------
create or replace function public.send_challenge(p_opponent uuid, p_exercise text, p_duration integer)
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
  -- ADDED: ranked matches are camera-verified, for these exercises only (packages/core MATCH_CAMERA_EXERCISES).
  if p_exercise is null or p_exercise not in ('pushup', 'squat', 'pullup', 'plank') then
    raise exception 'Ranked matches are push-ups, squats, pull-ups and planks only.' using errcode = '22023';
  end if;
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

-- ---------- 2. send_live_challenge (last defined: 20261217000000_live.sql) ----------
-- It already goes through send_challenge (so it already gets the check above); the check is repeated here so the
-- rule is visible and survives a later change to send_challenge.
create or replace function public.send_live_challenge(p_opponent uuid, p_exercise text, p_duration integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare bid uuid;
begin
  -- ADDED: same allow-list as send_challenge.
  if p_exercise is null or p_exercise not in ('pushup', 'squat', 'pullup', 'plank') then
    raise exception 'Ranked matches are push-ups, squats, pull-ups and planks only.' using errcode = '22023';
  end if;
  bid := public.send_challenge(p_opponent, p_exercise, p_duration);  -- friends only, duration, 10 a day
  -- A live invite is only worth answering while the challenger is waiting with the phone set up.
  update public.battles set mode = 'live', expires_at = now() + interval '10 minutes' where id = bid;
  return bid;
end;
$$;

revoke execute on function public.send_challenge(uuid, text, integer) from public, anon;
grant execute on function public.send_challenge(uuid, text, integer) to authenticated;
revoke execute on function public.send_live_challenge(uuid, text, integer) from public, anon;
grant execute on function public.send_live_challenge(uuid, text, integer) to authenticated;

-- respond_challenge, convert_to_async, live_ready and start_battle_set never create a battle or change its exercise:
-- not touched. battle_xp, release_battle_xp, judge_battle, submit_battle_set, submit_live_set: not touched.

-- ---------- 3. check_flags (last defined: 20261214000000_battles.sql) ----------
-- ADDED two keys, both information from the phone (a modified app can send anything; not proof):
--   'approximate' (boolean): the player skipped the match camera check. battle_sanity turns it into a review reason.
--   'referee' (text, at most 40 chars): the referee version that counted the set (REFEREE_VERSION).
-- Fits the existing workout_sessions.integrity_flags jsonb column: no schema change.
create or replace function public.check_flags(p_flags jsonb)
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
    elsif k in ('identical_timing', 'approximate') then  -- ADDED: 'approximate'
      if jsonb_typeof(v) <> 'boolean' then raise exception 'bad flag %', k using errcode = '22023'; end if;
    elsif k = 'referee' then  -- ADDED
      if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 40 then raise exception 'bad flag %', k using errcode = '22023'; end if;
    else
      raise exception 'unknown flag %', k using errcode = '22023';
    end if;
  end loop;
  return p_flags;
end;
$$;

-- ---------- 4. battle_sanity (last defined: 20261214000000_battles.sql) ----------
-- ADDED, for plank and approximate sets only (every other exercise is judged exactly as before):
--  a) Plank: the referee emits 1 valid rep per 2 s of good hold, so rep gaps are ~2 s every time. The "Every rep took
--     exactly the same time" rule flagged almost every clean plank set of 6+ reps. It no longer applies to plank;
--     instead a plank set may not hold longer than the clock allows (more than 1 rep per 2 s, or two reps closer than
--     1.5 s). Thresholds are first guesses, like the others.
--  b) 'approximate' flag: the player continued without passing the camera check -> review reason, so the battle is
--     'flagged' and gets no XP until clear_battle (the existing path).
create or replace function public.battle_sanity(p_session uuid, p_duration integer, p_elapsed numeric, p_flags jsonb)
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
  is_plank boolean;  -- ADDED
begin
  select exercise_id = 'plank' into is_plank from public.workout_sessions where id = p_session;  -- ADDED
  is_plank := coalesce(is_plank, false);                                                          -- ADDED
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
  -- CHANGED: not for plank (hold reps are evenly spaced by design).
  if not is_plank and (gaps >= 4 and spread < 0.02 or coalesce((p_flags ->> 'identical_timing')::boolean, false)) then
    reasons := array_append(reasons, 'Every rep took exactly the same time');
  end if;
  -- ADDED: plank can't hold longer than the clock.
  if is_plank and (n_valid > p_duration / 2.0 + 1 or min_gap < 1500) then
    reasons := array_append(reasons, 'Hold counted faster than the clock');
  end if;
  -- ADDED: camera check skipped by the player.
  if coalesce((p_flags ->> 'approximate')::boolean, false) then
    reasons := array_append(reasons, 'Approximate count: camera check skipped');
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
