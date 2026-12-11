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
