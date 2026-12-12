-- PR Exercise database setup: PART 07 of 09 (from old chunk 03). Paste the WHOLE file, then Run.
-- Last line must be: commit;   Run parts in order, each once.
begin;
-- ---------- 4. Live flow ----------
create function public.send_live_challenge(p_opponent uuid, p_exercise text, p_duration integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare bid uuid;
begin
  bid := public.send_challenge(p_opponent, p_exercise, p_duration);  -- friends only, duration, 10 a day
  -- A live invite is only worth answering while the challenger is waiting with the phone set up.
  update public.battles set mode = 'live', expires_at = now() + interval '10 minutes' where id = bid;
  return bid;
end;
$$;

-- Marks the caller ready (they passed the setup check). Opens their session. When both are ready the
-- server sets starts_at; that, not either phone's clock, is the start signal. Safe to call again.
create function public.live_ready(p_battle uuid)
returns jsonb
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
  if b.mode <> 'live' then raise exception 'Not a live battle' using errcode = 'P0001'; end if;
  sid := case when me = b.challenger_id then b.challenger_session else b.opponent_session end;
  if b.status = 'accepted' then
    if now() >= b.expires_at then raise exception 'This challenge expired' using errcode = 'P0001'; end if;
    if sid is null then
      insert into public.workout_sessions (user_id, exercise_id) values (me, b.exercise_id) returning id into sid;
    end if;
    update public.battles set
      challenger_session = case when me = challenger_id then sid else challenger_session end,
      opponent_session = case when me = opponent_id then sid else opponent_session end,
      ready_challenger = ready_challenger or me = challenger_id,
      ready_opponent = ready_opponent or me = opponent_id
    where id = b.id returning * into b;
    if b.ready_challenger and b.ready_opponent then
      update public.battles set status = 'live', starts_at = clock_timestamp() + (select countdown from public.live_rules())
        where id = b.id returning * into b;
      -- Both sets are timed from the start signal (submit, sanity and finish all use started_at).
      update public.workout_sessions set started_at = b.starts_at where id in (b.challenger_session, b.opponent_session);
    end if;
  elsif b.status <> 'live' then
    raise exception 'Waiting for your friend to accept' using errcode = 'P0001';
  end if;
  return jsonb_build_object('status', b.status, 'starts_at', b.starts_at, 'session_id', sid, 'server_now', clock_timestamp());
end;
$$;

-- Rep events of a live set are accepted only inside the set window, and never ahead of server time.
-- Out-of-window rows are dropped (not an error), so a retried batch upload still stores the rows that count.
create function public.live_rep_window()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare b public.battles; t timestamptz := clock_timestamp();
begin
  select * into b from public.battles where mode = 'live' and new.session_id in (challenger_session, opponent_session);
  if not found then return new; end if;
  if b.status <> 'live'
     or t < b.starts_at
     or t > b.starts_at + make_interval(secs => b.duration_s) + (select reconnect from public.live_rules())
     or new.at_ms is null
     or new.at_ms > b.duration_s * 1000 + 500                                   -- after the set ended
     or new.at_ms > extract(epoch from t - b.starts_at) * 1000 + 2000           -- claims a time that hasn't happened yet
  then
    return null;
  end if;
  return new;
end;
$$;
create trigger rep_events_live_window before insert on public.rep_events
  for each row execute function public.live_rep_window();

-- Internal: judge when both sets are in; after the leave deadline, the one who never submitted has left.
create function public.settle_live(p_battle uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.battles;
  open_users uuid[];
begin
  select * into b from public.battles where id = p_battle for update;
  if b.status <> 'live' then return b.status; end if;
  if (select count(*) from public.workout_sessions where id in (b.challenger_session, b.opponent_session) and ended_at is not null) = 2 then
    perform public.judge_battle(b.id);
    return (select status from public.battles where id = b.id);
  end if;
  if clock_timestamp() < b.starts_at + make_interval(secs => b.duration_s) + (select leave from public.live_rules()) then
    return 'live';  -- the other phone may still be uploading
  end if;
  select array_agg(user_id) into open_users from public.workout_sessions
    where id in (b.challenger_session, b.opponent_session) and ended_at is null;
  -- Close the open set(s) with what arrived; credited reps follow the same cap as submit.
  update public.workout_sessions s set ended_at = now(), xp = 0, valid_reps = (
      select count(*) from (select 1 from public.rep_events r where r.session_id = s.id and r.valid
        and r.at_ms <= b.duration_s * 1000 + 500 order by r.rep_no limit floor(b.duration_s / 0.8)::integer) c)
    where id in (b.challenger_session, b.opponent_session) and ended_at is null;
  if cardinality(open_users) = 2 then
    -- Neither submitted. Nobody to give a result to.
    update public.battles set status = 'expired', judged_at = now() where id = b.id;
    return 'expired';
  end if;
  insert into public.battle_results (battle_id, user_id, valid_reps, form_score, xp_due)
    select b.id, s.user_id, s.valid_reps, s.form_avg, 0 from public.workout_sessions s
    where s.id in (b.challenger_session, b.opponent_session);
  -- No winner and no XP either way: the one who stayed isn't punished, and leaving can't hand a friend a free win.
  update public.battles set status = 'left', left_id = open_users[1], winner_id = null, judged_at = now() where id = b.id;
  return 'left';
end;
$$;

-- The caller's live set is over: close it, run the same sanity checks as async battles, judge if both are in.
create function public.submit_live_set(p_battle uuid, p_flags jsonb default '{}'::jsonb)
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
  if b.mode <> 'live' or b.starts_at is null then raise exception 'Not a running live battle' using errcode = 'P0001'; end if;
  select * into s from public.workout_sessions
    where id = case when me = b.challenger_id then b.challenger_session else b.opponent_session end
    for update;
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
  if s.ended_at is not null then raise exception 'session already finished' using errcode = 'P0001'; end if;
  if b.status <> 'live' then raise exception 'This battle is already over' using errcode = 'P0001'; end if;
  elapsed := extract(epoch from (clock_timestamp() - b.starts_at));
  if elapsed < b.duration_s - 2 then raise exception 'The set is not over yet' using errcode = 'P0001'; end if;

  select count(*) into credited from (
    select 1 from public.rep_events
    where session_id = s.id and valid and at_ms <= b.duration_s * 1000 + 500
    order by rep_no
    limit floor(b.duration_s / 0.8)::integer
  ) r;
  update public.workout_sessions set ended_at = now(), valid_reps = credited, xp = 0, integrity_flags = p_flags
    where id = s.id;

  reasons := public.battle_sanity(s.id, b.duration_s, elapsed, p_flags);
  update public.battles
    set review = review || coalesce((select jsonb_agg(jsonb_build_object('user_id', me, 'reason', x)) from unnest(reasons) x), '[]')
    where id = b.id;
  return jsonb_build_object('status', public.settle_live(b.id), 'valid_reps', credited, 'review', to_jsonb(reasons));
end;
$$;

-- Either player: "is it over?" Judges, or after the leave deadline marks who left. Safe to call any time.
create function public.settle_live_battle(p_battle uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.battles where id = p_battle and auth.uid() in (challenger_id, opponent_id) and mode = 'live') then
    raise exception 'battle not found' using errcode = 'P0002';
  end if;
  return public.settle_live(p_battle);
end;
$$;

-- Realtime not available: turn a live battle that hasn't started into a normal async one (challenger plays first).
create function public.convert_to_async(p_battle uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare b public.battles;
begin
  select * into b from public.battles where id = p_battle and auth.uid() in (challenger_id, opponent_id) for update;
  if not found then raise exception 'battle not found' using errcode = 'P0002'; end if;
  if b.mode <> 'live' or b.status not in ('pending', 'accepted') then
    raise exception 'Only a live battle that has not started can be switched' using errcode = 'P0001';
  end if;
  if now() >= b.expires_at then raise exception 'This challenge expired' using errcode = 'P0001'; end if;
  update public.battles set mode = 'async', status = 'pending', ready_challenger = false, ready_opponent = false,
      challenger_session = null, opponent_session = null, expires_at = now() + interval '48 hours'
    where id = b.id;
  -- Sessions opened by live_ready hold no reps (the window refused them): drop them, async opens fresh ones.
  delete from public.workout_sessions where id in (b.challenger_session, b.opponent_session) and ended_at is null;
  return 'pending';
end;
$$;

revoke execute on function public.settle_live(uuid), public.live_rep_window(), public.live_rules() from public, anon, authenticated;
revoke execute on function public.send_live_challenge(uuid, text, integer), public.live_ready(uuid), public.submit_live_set(uuid, jsonb),
  public.settle_live_battle(uuid), public.convert_to_async(uuid), public.server_now() from public, anon;
grant execute on function public.send_live_challenge(uuid, text, integer), public.live_ready(uuid), public.submit_live_set(uuid, jsonb),
  public.settle_live_battle(uuid), public.convert_to_async(uuid), public.server_now() to authenticated;

-- ---------- 5. Realtime channel "battle:<id>": only the two players may join, send or listen ----------
-- Private channels check these policies (Supabase Realtime Authorization). Nothing but the preview goes over it.
do $do$
begin
  if to_regclass('realtime.messages') is not null then
    create policy "live battle players read" on realtime.messages for select to authenticated using (
      realtime.topic() like 'battle:%' and exists (
        select 1 from public.battles b where b.id::text = substr(realtime.topic(), 8) and b.mode = 'live'
          and (select auth.uid()) in (b.challenger_id, b.opponent_id)));
    create policy "live battle players send" on realtime.messages for insert to authenticated with check (
      realtime.topic() like 'battle:%' and exists (
        select 1 from public.battles b where b.id::text = substr(realtime.topic(), 8) and b.mode = 'live'
          and (select auth.uid()) in (b.challenger_id, b.opponent_id)));
  end if;
end;
$do$;
insert into supabase_migrations.schema_migrations (version, name) values ('20261217000000', 'live');

commit;
