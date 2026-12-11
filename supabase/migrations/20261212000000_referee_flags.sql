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
