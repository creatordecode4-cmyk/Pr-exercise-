-- Phase 8A: battle_replay(). Uses tests.play from zzz_battle_test.sql. A, B friends; D friend of A; C stranger.
\set A '''00000000-0000-0000-0000-00000000000a'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set D '''00000000-0000-0000-0000-00000000000d'''

reset role;
-- A judged battle (A vs B) from the battle tests: both players see both sides.
select id as done_b from public.battles where status in ('done', 'flagged') and challenger_id = :A
  and opponent_session is not null order by created_at limit 1 \gset
set role authenticated;
select tests.as_user(:A);
select tests.ok((select count(distinct user_id) from public.battle_replay(:'done_b')) = 2, 'judged battle: player sees both sides');
select tests.ok((select bool_and(at_ms is not null) from public.battle_replay(:'done_b')), 'replay rows carry rep timing');
select tests.as_user(:C);
select tests.throws(format('select * from public.battle_replay(%L)', :'done_b'), 'stranger cannot replay');
select tests.as_user(:D);
select tests.throws(format('select * from public.battle_replay(%L)', :'done_b'), 'friend of one player cannot replay');
select tests.as_user(null);
select tests.throws(format('select * from public.battle_replay(%L)', :'done_b'), 'signed out cannot replay');

-- Not judged yet: D played, A has accepted but not played. A must not see D's rhythm.
select tests.as_user(:D);
select public.send_challenge(:A, 'squat', 30) as open_b \gset
reset role;
select tests.play(:'open_b', :D, tests.reps(3, 0.9), 31);
set role authenticated;
select tests.as_user(:A);
select public.respond_challenge(:'open_b', true);
select tests.ok((select count(*) from public.battle_replay(:'open_b')) = 0, 'before judging: opponent reps hidden');
select tests.as_user(:D);
select tests.ok((select count(*) from public.battle_replay(:'open_b')) = 3, 'before judging: own reps visible');
reset role;
select tests.play(:'open_b', :A, tests.reps(2, 0.9), 31);
set role authenticated;
select tests.as_user(:A);
select tests.ok((select count(*) from public.battle_replay(:'open_b')) = 5, 'after judging: both sides visible');
reset role;
set role anon;
select tests.throws(format('select * from public.battle_replay(%L)', :'open_b'), 'anon has no replay');
reset role;
