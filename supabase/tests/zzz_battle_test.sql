-- Phase 6: friends + async battles. Runs last. A, B friends; C stranger; D (new) friend of A only.
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set D '''00000000-0000-0000-0000-00000000000d'''

reset role;
insert into auth.users (id, email) values (:D, 'dev@example.com');

-- Test helpers (owner rights: rep inserts and backdating need it; the battle functions still check auth.uid()).
-- n valid reps with a human rhythm (gaps 1.0-1.2 s, never identical).
create function tests.reps(n integer, form real, gap integer default 1000) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', i, 'form', form, 'at', 500 + i * gap + (i % 3) * 90)), '[]')
  from generate_series(1, n) i $$;
-- One player's whole set: start, upload reps, pretend it took `secs` seconds, submit.
create function tests.play(battle uuid, who text, reps jsonb, secs integer, flags jsonb default '{}') returns jsonb
language plpgsql as $$
declare sid uuid;
begin
  perform tests.as_user(who);
  sid := public.start_battle_set(battle);
  insert into public.rep_events (session_id, rep_no, valid, form_score, angles, at_ms)
  select sid, (r ->> 'n')::int, coalesce((r ->> 'valid')::boolean, true), (r ->> 'form')::real,
         coalesce(r -> 'angles', '{"knee_min": 85, "knee_top": 165}'), (r ->> 'at')::int
  from jsonb_array_elements(reps) r;
  update public.workout_sessions set started_at = now() - make_interval(secs => secs) where id = sid;
  return public.submit_battle_set(battle, flags);
end $$;
create function tests.xp(who text, ex text) returns integer language sql as $$
  select coalesce((select xp from public.ranks where user_id = who::uuid and exercise_id = ex), 0) $$;

-- ===== usernames, friend requests, presence =====
select tests.ok((select string_agg(username, ',' order by username) from public.profiles) = 'aman,dev,rohan,stranger',
  'every profile has a username (from the name, lower-case)');
set role authenticated;
select tests.as_user(:A);
select tests.throws($$select public.request_friend('nobody_here')$$, 'unknown username refused');
select tests.throws($$select public.request_friend('rohan')$$, 'cannot befriend yourself');
select tests.throws($$insert into public.friendships (user_id, friend_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000d')$$,
  'no direct friend inserts (rate limit cannot be skipped)');
select tests.as_user(:D);
select tests.ok((select public.request_friend('  Rohan ') ->> 'display_name') = 'Rohan', 'request by username (trimmed, any case) returns their card');
select tests.ok((select status from public.friendships where friend_id = :A) = 'pending', 'D asked A: pending');
select tests.as_user(:A);
select public.request_friend('dev');
select tests.ok((select status from public.friendships where user_id = :D) = 'accepted', 'asking back accepts');
select tests.ok(not exists (select 1 from public.friendships where user_id = :A and friend_id = :D), 'no duplicate reverse row');

select tests.as_user(:B);
select public.touch_presence();
select tests.as_user(:A);
select tests.ok((select online from public.profile_cards where id = :B), 'friend B shows online after touch_presence');
select tests.ok((select online from public.profile_cards where id = :A) is null, 'own card has no online status');
reset role;
update public.profiles set last_seen_at = now() - interval '10 minutes' where id = :B;
update public.profiles set last_seen_at = now() + interval '1 day' where id = :D;
set role authenticated;
select tests.as_user(:A);
select tests.ok(not (select online from public.profile_cards where id = :B), 'seen 10 min ago = offline');
select tests.ok(not (select online from public.profile_cards where id = :D), 'a future last_seen is never online');
select tests.ok((select count(*) from public.profiles) = 1, 'still only own full profile readable');

-- ===== battle 1, played through the real role: more valid reps wins =====
select tests.throws($$select public.send_challenge('00000000-0000-0000-0000-00000000000b', 'squat', 45)$$, 'duration must be 30/60/90');
select public.send_challenge(:B, 'squat', 30) as b1 \gset
select tests.ok((select status = 'pending' and expires_at between now() + interval '47 hours' and now() + interval '49 hours'
  from public.battles where id = :'b1'), 'new challenge: pending, expires in 48 h');
select tests.as_user(:B);
select tests.throws(format('select public.respond_challenge(%L, true)', :'b1'), 'B cannot accept before A has played');
select tests.throws(format('select public.start_battle_set(%L)', :'b1'), 'B cannot play before accepting');
select tests.as_user(:A);
select public.start_battle_set(:'b1') as s1 \gset
select tests.ok(public.start_battle_set(:'b1') = :'s1'::uuid, 're-opening after a crash returns the same set (same start time)');
insert into public.rep_events (session_id, rep_no, valid, form_score, angles, at_ms) values
  (:'s1', 1, true, 0.9, '{"knee_min": 80, "knee_top": 165}', 1500),
  (:'s1', 2, true, 0.9, '{"knee_min": 82, "knee_top": 166}', 2700),
  (:'s1', 3, true, 0.9, '{"knee_min": 84, "knee_top": 164}', 4100),
  (:'s1', 4, false, 0.0, '{}', 5600);
select tests.throws(format('select public.finish_session(%L)', :'s1'), 'a battle set cannot be cashed in as a training set');
reset role;
update public.workout_sessions set started_at = now() - interval '31 seconds' where id = :'s1';
set role authenticated;
select tests.as_user(:A);
select tests.ok((public.submit_battle_set(:'b1') ->> 'status') = 'waiting', 'challenger done: waiting for opponent');
select tests.throws(format('select public.submit_battle_set(%L)', :'b1'), 'cannot submit twice');
select tests.as_user(:B);
select tests.ok(public.respond_challenge(:'b1', true) = 'accepted', 'B accepts');
reset role;
select tests.xp(:A, 'squat') as a_before, tests.xp(:B, 'squat') as b_before \gset
select (public.battle_xp(public.rank_step(:a_before), public.rank_step(:b_before))).* \gset exp_
select tests.play(:'b1', :B, tests.reps(2, 0.95), 31);
select tests.ok((select status = 'done' and winner_id = :A from public.battles where id = :'b1'), 'more valid reps wins (3 > 2)');
select tests.ok((select xp_awarded from public.battle_results where battle_id = :'b1' and user_id = :A) = :exp_winner, 'winner XP from battle_xp');
select tests.ok((select xp_awarded from public.battle_results where battle_id = :'b1' and user_id = :B) = :exp_loser, 'loser XP from battle_xp');
select tests.ok(tests.xp(:A, 'squat') = :a_before + :exp_winner and tests.xp(:B, 'squat') = :b_before + :exp_loser, 'XP landed in ranks');
select tests.ok((select abs(depth - 82) < 0.01 from public.battle_results where battle_id = :'b1' and user_id = :A), 'depth = mean knee_min of valid reps');

-- ===== who can see it =====
set role authenticated;
select tests.as_user(:C);
select tests.ok((select count(*) from public.battles where id = :'b1') = 0, 'stranger C cannot read the A-B battle');
select tests.throws(format('select public.submit_battle_set(%L)', :'b1'), 'C cannot submit to the A-B battle');
select tests.throws(format('select public.start_battle_set(%L)', :'b1'), 'C cannot play in the A-B battle');
select tests.as_user(:D);
select tests.ok((select count(*) from public.battles where id = :'b1') = 0, 'D (friend of A only) cannot read the A-B battle');
select tests.ok((select count(*) from public.battle_results where battle_id = :'b1') = 0, 'D cannot read A-B results');
select tests.throws(format('update public.battles set winner_id = %L', :D), 'D cannot write battles');
select tests.as_user(:B);
select tests.ok((select count(*) from public.battle_results where battle_id = :'b1') = 2, 'player B reads both results');
select tests.ok((select count(*) from public.rep_events where session_id = :'s1') = 0, 'B cannot read A rep events');
select tests.throws(format('select public.clear_battle(%L)', :'b1'), 'players cannot call clear_battle');
select tests.throws(format('select public.judge_battle(%L)', :'b1'), 'players cannot call judge_battle');
reset role;

-- ===== tiebreaker and draw =====
select tests.as_user(:A);
select public.send_challenge(:B, 'pushup', 30) as b2 \gset
select tests.play(:'b2', :A, tests.reps(4, 0.7), 31);
select tests.as_user(:B); select public.respond_challenge(:'b2', true);
select tests.play(:'b2', :B, tests.reps(4, 0.9), 31);
select tests.ok((select winner_id = :B from public.battles where id = :'b2'), 'same reps: better form wins');

select tests.as_user(:A);
select public.send_challenge(:B, 'pushup', 30) as b3 \gset
select tests.play(:'b3', :A, tests.reps(3, 0.8), 31);
select tests.as_user(:B); select public.respond_challenge(:'b3', true);
select tests.play(:'b3', :B, tests.reps(3, 0.8), 31);
select tests.ok((select winner_id is null and status = 'done' from public.battles where id = :'b3'), 'same reps and form: draw');
select tests.ok((select array_agg(xp_awarded) = '{30,30}' from public.battle_results where battle_id = :'b3'), 'draw: 30 XP each');

-- A loser with zero valid reps gets nothing.
select tests.as_user(:A);
select public.send_challenge(:B, 'plank', 30) as b4 \gset
select tests.play(:'b4', :A, tests.reps(5, 0.9, 2000), 31);
select tests.as_user(:B); select public.respond_challenge(:'b4', true);
select tests.play(:'b4', :B, '[]', 31);
select tests.ok((select xp_awarded from public.battle_results where battle_id = :'b4' and user_id = :B) = 0, 'no XP for zero valid reps');

-- ===== expiry =====
select tests.as_user(:A);
select public.send_challenge(:B, 'squat', 60) as b5 \gset
select tests.play(:'b5', :A, tests.reps(3, 0.9), 61);
update public.battles set expires_at = now() - interval '1 minute' where id = :'b5';
select tests.as_user(:B);
select tests.throws(format('select public.respond_challenge(%L, true)', :'b5'), 'expired: cannot accept');
select tests.throws(format('select public.start_battle_set(%L)', :'b5'), 'expired: cannot play');

-- ===== flagged battles give no XP until cleared =====
select tests.as_user(:A);
select public.send_challenge(:B, 'squat', 30) as b6 \gset
-- Machine rhythm: every rep exactly 1000 ms apart.
select tests.play(:'b6', :A, (select jsonb_agg(jsonb_build_object('n', i, 'form', 0.9, 'at', i * 1000)) from generate_series(1, 6) i), 31);
select tests.as_user(:B); select public.respond_challenge(:'b6', true);
select tests.xp(:A, 'squat') as a6, tests.xp(:B, 'squat') as b6x \gset
select tests.play(:'b6', :B, tests.reps(2, 0.9), 31);
select tests.ok((select status = 'flagged' and winner_id = :A from public.battles where id = :'b6'), 'identical timing: judged but flagged for review');
select tests.ok((select review -> 0 ->> 'reason' from public.battles where id = :'b6') = 'Every rep took exactly the same time', 'review says why');
select tests.ok((select sum(xp_awarded) from public.battle_results where battle_id = :'b6') = 0
  and tests.xp(:A, 'squat') = :a6 and tests.xp(:B, 'squat') = :b6x, 'flagged: no XP for anyone');
select public.clear_battle(:'b6');
select tests.ok((select status from public.battles where id = :'b6') = 'done'
  and tests.xp(:A, 'squat') > :a6 and tests.xp(:B, 'squat') > :b6x, 'cleared by a reviewer: XP given');
select tests.throws(format('select public.clear_battle(%L)', :'b6'), 'XP can be cleared only once');

-- ===== each sanity rule (called directly on hand-made sets) =====
create function tests.sanity(reps jsonb, secs numeric, flags jsonb default '{}') returns text[] language plpgsql as $$
declare sid uuid;
begin
  insert into public.workout_sessions (user_id, exercise_id) values ('00000000-0000-0000-0000-00000000000c', 'squat') returning id into sid;
  insert into public.rep_events (session_id, rep_no, valid, form_score, angles, at_ms)
  select sid, (r ->> 'n')::int, true, 0.9, coalesce(r -> 'angles', '{"knee_min": 85, "knee_top": 165}'), (r ->> 'at')::int
  from jsonb_array_elements(reps) r;
  return public.battle_sanity(sid, 30, secs, flags);
end $$;
select tests.ok(tests.sanity(tests.reps(10, 0.9), 31) = '{}', 'a normal set passes every check');
select tests.ok(tests.sanity(tests.reps(10, 0.9, 300), 31) @> '{"Reps faster than humanly possible"}', 'reps 0.3 s apart: too fast');
select tests.ok(tests.sanity(tests.reps(40, 0.9, 760), 31) @> '{"Reps faster than humanly possible"}', '40 reps in 30 s: too many');
select tests.ok(tests.sanity('[{"n": 1, "at": 900, "angles": {"knee_min": 250, "knee_top": 260}}]', 31) @> '{"Impossible joint angles"}', 'knee at 250 degrees: impossible');
select tests.ok(tests.sanity('[{"n": 1, "at": 900, "angles": {"knee_min": 170, "knee_top": 90}}]', 31) @> '{"Impossible joint angles"}', 'bottom above top: impossible');
select tests.ok(tests.sanity('[{"n": 1}]', 31) @> '{"Rep timing missing"}', 'missing rep time is flagged');
select tests.ok(tests.sanity(tests.reps(5, 0.9), 12) @> '{"Set ended before the time was up"}', 'too short');
select tests.ok(tests.sanity(tests.reps(5, 0.9), 900) @> '{"Set took too long to upload"}', 'too long');
select tests.ok(tests.sanity(tests.reps(5, 0.9), 31, '{"pose_jump": 1}') @> '{"Tracking jumped during the set"}', 'phone flag: pose jump');

-- Reps after the time limit don't count.
select tests.as_user(:A);
select public.send_challenge(:B, 'squat', 30) as b7 \gset
select tests.ok((tests.play(:'b7', :A, '[{"n":1,"form":0.9,"at":5000},{"n":2,"form":0.9,"at":20000},{"n":3,"form":0.9,"at":45000}]', 31) ->> 'valid_reps')::int = 2,
  'a rep after the timer is not counted');

-- ===== rate limit =====
set role authenticated;
select tests.as_user(:A);
select tests.throws($q$do $d$ begin for i in 1..10 loop perform public.send_challenge('00000000-0000-0000-0000-00000000000b', 'squat', 30); end loop; end $d$$q$,
  'more than 10 challenges a day refused');
reset role;
select tests.ok((select count(*) from public.battles where challenger_id = :A and created_at > now() - interval '1 day') <= 10, 'never more than 10 a day');
