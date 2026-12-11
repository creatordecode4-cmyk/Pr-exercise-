-- Phase 8B: live battles. Time is moved by shifting starts_at back (the server reads clock_timestamp()).
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''

reset role;
update public.battles set created_at = created_at - interval '2 days';  -- earlier tests used up the daily challenge limit
-- Pretend `secs` more seconds of the live set have passed.
create function tests.shift(battle uuid, secs integer) returns void language sql as $$
  update public.battles set starts_at = starts_at - make_interval(secs => secs) where id = battle;
  update public.workout_sessions set started_at = started_at - make_interval(secs => secs)
    where id in (select unnest(array[challenger_session, opponent_session]) from public.battles where id = battle) $$;
-- One rep from the caller into their live session; returns rows stored (0 = rejected by the window).
create function tests.rep(battle uuid, n integer, at_ms integer, valid boolean default true) returns integer language plpgsql as $$
declare k integer;
begin
  insert into public.rep_events (session_id, rep_no, valid, form_score, at_ms)
  select case when auth.uid() = challenger_id then challenger_session else opponent_session end, n, valid, 0.9, at_ms
  from public.battles where id = battle;
  get diagnostics k = row_count;
  return k;
end $$;
grant execute on all functions in schema tests to authenticated;
set role authenticated;

-- ===== invite, accept, ready =====
select tests.as_user(:B);
select public.send_live_challenge(:A, 'pushup', 30) as l1 \gset
select tests.ok((select mode = 'live' and status = 'pending' and expires_at < now() + interval '11 minutes' from public.battles where id = :'l1'),
  'live invite: pending, expires in 10 min');
select tests.throws(format('select public.start_battle_set(%L)', :'l1'), 'async start refused on a live battle');
select tests.throws(format('select public.live_ready(%L)', :'l1'), 'cannot get ready before the friend accepts');
select tests.as_user(:C);
select tests.throws(format('select public.live_ready(%L)', :'l1'), 'stranger cannot join');
select tests.throws(format('select public.respond_challenge(%L, true)', :'l1'), 'stranger cannot accept');
select tests.as_user(:A);
select tests.ok(public.respond_challenge(:'l1', true) = 'accepted', 'live: friend accepts right away (no set first)');

select tests.as_user(:B);
select tests.ok((public.live_ready(:'l1') ->> 'status') = 'accepted', 'first ready: still waiting for the other');
select tests.ok(tests.rep(:'l1', 1, 500) = 0, 'rep before the battle started: rejected');
select tests.ok((public.live_ready(:'l1') ->> 'starts_at') is null, 'ready twice is harmless, no start yet');
select tests.as_user(:A);
select public.live_ready(:'l1') as r \gset
select tests.ok((:'r'::jsonb ->> 'status') = 'live', 'second ready: live');
select tests.ok((select starts_at between now() + interval '3 seconds' and clock_timestamp() + interval '5 seconds' from public.battles where id = :'l1'),
  'server sets the start 4 s ahead (signal + 3-2-1)');
select tests.ok((:'r'::jsonb ->> 'server_now') is not null, 'ready returns server time for the phone clock offset');
reset role;
select tests.ok((select count(*) = 2 from public.workout_sessions s join public.battles b on s.id in (b.challenger_session, b.opponent_session)
  where b.id = :'l1' and s.started_at = b.starts_at), 'both sets are timed from the server start');
set role authenticated;
select tests.ok(tests.rep(:'l1', 1, 0) = 0, 'rep during the countdown: rejected');
select tests.throws(format('select public.submit_live_set(%L)', :'l1'), 'cannot submit before the time is up');

-- ===== realtime channel: only the two players =====
select set_config('realtime.topic', 'battle:' || :'l1', false);
select tests.ok(tests.affected($$insert into realtime.messages (topic, event, payload) values (realtime.topic(), 'rep', '{"n":1}')$$) = 1,
  'player may broadcast on the battle channel');
select tests.as_user(:C);
select tests.throws($$insert into realtime.messages (topic, event, payload) values (realtime.topic(), 'rep', '{"n":1}')$$, 'stranger cannot broadcast');
select tests.ok((select count(*) from realtime.messages) = 0, 'stranger cannot listen');
select tests.as_user(:B);
select tests.ok((select count(*) from realtime.messages) = 1, 'the opponent can listen');

-- ===== the set: window checks =====
reset role; select tests.shift(:'l1', 10); set role authenticated;   -- ~6 s into the set
select tests.as_user(:A);
select tests.ok(tests.rep(:'l1', 1, 1100) = 1, 'rep inside the window: stored');
select tests.ok(tests.rep(:'l1', 2, 20000) = 0, 'rep claiming a time that has not happened yet: rejected');
select tests.ok(tests.rep(:'l1', 2, null) = 0, 'rep without timing: rejected');
reset role; select tests.shift(:'l1', 30); set role authenticated;   -- ~36 s: set over, within the 15 s reconnect window
select tests.ok(tests.rep(:'l1', 2, 2400) + tests.rep(:'l1', 3, 3500) + tests.rep(:'l1', 4, 4900) + tests.rep(:'l1', 5, 6000) = 4,
  'reps buffered during a short drop still count inside the reconnect window');
select tests.ok(tests.rep(:'l1', 6, 31000) = 0, 'rep timed after the set ended: rejected');
select tests.as_user(:B);
select tests.ok(tests.rep(:'l1', 1, 1300) + tests.rep(:'l1', 2, 2500) + tests.rep(:'l1', 3, 3900) = 3, 'B reps stored');

-- ===== server judges =====
select tests.xp(:A, 'pushup') as a_before \gset
select tests.as_user(:A);
select tests.ok((public.submit_live_set(:'l1') ->> 'status') = 'live', 'first submit: waits for the other set');
select tests.as_user(:B);
select tests.ok((public.submit_live_set(:'l1') ->> 'status') = 'done', 'second submit: judged');
select tests.ok((select winner_id = :A from public.battles where id = :'l1'), 'server picks the winner (5 valid reps vs 3)');
select tests.ok(tests.xp(:A, 'pushup') > :a_before, 'winner XP given by the server');
select tests.throws(format('select public.submit_live_set(%L)', :'l1'), 'no second submit');
select tests.throws(format('select public.convert_to_async(%L)', :'l1'), 'a finished live battle cannot be switched');

-- ===== disconnect: B never submits =====
select tests.as_user(:B);
select public.send_live_challenge(:A, 'pushup', 30) as l2 \gset
select tests.as_user(:A); select public.respond_challenge(:'l2', true); select public.live_ready(:'l2');
select tests.as_user(:B); select public.live_ready(:'l2');
reset role; select tests.shift(:'l2', 25); set role authenticated;
select tests.ok(tests.rep(:'l2', 1, 1000) = 1, 'B does one rep, then drops');
select tests.as_user(:A);
select tests.ok(tests.rep(:'l2', 1, 1200) + tests.rep(:'l2', 2, 2300) = 2, 'A keeps going');
reset role; select tests.shift(:'l2', 25); set role authenticated;   -- ~46 s: past the reconnect window
select tests.as_user(:B);
select tests.ok(tests.rep(:'l2', 2, 2000) = 0, 'B comes back too late: rep rejected');
select tests.as_user(:A);
select tests.xp(:A, 'pushup') as a2 \gset
select tests.xp(:B, 'pushup') as b2 \gset
select tests.ok((public.submit_live_set(:'l2', '{"pose_jump": 2}') -> 'review') ? 'Tracking jumped during the set', 'same anti-cheat checks as async battles');
select tests.ok(public.settle_live_battle(:'l2') = 'live', 'before the leave deadline: still waiting for B');
select tests.as_user(:C);
select tests.throws(format('select public.settle_live_battle(%L)', :'l2'), 'stranger cannot settle');
reset role; select tests.shift(:'l2', 50); set role authenticated;   -- > 60 s after the end
select tests.as_user(:A);
select tests.ok(public.settle_live_battle(:'l2') = 'left', 'after the deadline: opponent left');
select tests.ok((select left_id = :B and winner_id is null from public.battles where id = :'l2'), 'B marked as the one who left, no winner');
select tests.ok(tests.xp(:A, 'pushup') = :a2 and tests.xp(:B, 'pushup') = :b2, 'no XP either way (no penalty, no free win)');
select tests.ok((select count(*) = 2 and sum(xp_due) = 0 from public.battle_results where battle_id = :'l2'), 'results kept for display, 0 XP');
select tests.as_user(:B);
select tests.throws(format('select public.submit_live_set(%L)', :'l2'), 'the one who left cannot submit afterwards');

-- ===== nobody submits: expired =====
select public.send_live_challenge(:A, 'squat', 30) as l3 \gset
select tests.as_user(:A); select public.respond_challenge(:'l3', true); select public.live_ready(:'l3');
select tests.as_user(:B); select public.live_ready(:'l3');
reset role; select tests.shift(:'l3', 120); set role authenticated;
select tests.ok(public.settle_live_battle(:'l3') = 'expired', 'both gone: expired, no result');

-- ===== no realtime: switch to async =====
select public.send_live_challenge(:A, 'squat', 60) as l4 \gset
select tests.as_user(:A);
select tests.ok(public.convert_to_async(:'l4') = 'pending', 'either player can switch a not-started live battle to async');
select tests.ok((select mode = 'async' and status = 'pending' and expires_at > now() + interval '47 hours' from public.battles where id = :'l4'),
  'now a normal async battle with 48 h');
select tests.as_user(:B);
select tests.ok(public.start_battle_set(:'l4') is not null, 'challenger plays first, as in any async battle');
select tests.throws(format('select public.live_ready(%L)', :'l4'), 'no longer live');
