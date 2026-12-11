-- Server-side XP tests. Runs after rls_test.sql (uses users A, B friends; C stranger).
-- Expected XP numbers match packages/core/rank.ts (BASE_REP_XP = 10, round once per session).
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''

set role authenticated;
select tests.as_user(:A);

-- ===== direct writes are gone =====
select tests.throws($$insert into public.ranks (exercise_id, xp) values ('squat', 100)$$, 'A cannot insert own rank');
select tests.throws($$update public.ranks set xp = 99999 where user_id = auth.uid()$$, 'A cannot update own XP');
select tests.throws($$delete from public.ranks where user_id = auth.uid()$$, 'A cannot delete own rank');
select tests.throws($$insert into public.workout_sessions (exercise_id, xp) values ('squat', 500)$$, 'A cannot set session XP');
select tests.throws($$insert into public.workout_sessions (exercise_id, started_at) values ('squat', now() - interval '1 hour')$$, 'A cannot backdate a session');
select tests.throws($$update public.workout_sessions set ended_at = now()$$, 'A cannot end a session by hand');
select tests.throws($$insert into public.battle_results (battle_id, valid_reps, xp_awarded) values ('33333333-3333-3333-3333-333333333333', 1, 120)$$, 'A cannot award battle XP');

-- ===== a normal squat session =====
insert into public.workout_sessions (id, exercise_id) values ('44444444-4444-4444-4444-444444444444', 'squat');
insert into public.rep_events (session_id, rep_no, valid, form_score) values
  ('44444444-4444-4444-4444-444444444444', 1, true, 0.85),
  ('44444444-4444-4444-4444-444444444444', 2, true, 0.85),
  ('44444444-4444-4444-4444-444444444444', 3, true, 0.85),
  ('44444444-4444-4444-4444-444444444444', 4, false, 1.0);
select tests.throws($$update public.rep_events set form_score = 1$$, 'A cannot edit uploaded reps');
select tests.throws($$delete from public.rep_events$$, 'A cannot delete uploaded reps');

-- Pretend the set took 60 s (server time). Only the DB owner can do this.
reset role;
update public.workout_sessions set started_at = now() - interval '60 seconds' where id = '44444444-4444-4444-4444-444444444444';
set role authenticated;

select tests.as_user(:B);
select tests.throws($$select public.finish_session('44444444-4444-4444-4444-444444444444')$$, 'B cannot finish A session');

select tests.as_user(:A);
create temp table r1 as select public.finish_session('44444444-4444-4444-4444-444444444444') as j;
select tests.ok((select (j->>'xp_gained')::int from r1) = 26, '3 reps at form 0.85 = 25.5 -> 26 XP; flagged rep = 0');
select tests.ok((select (j->>'valid_reps')::int from r1) = 3, 'valid_reps counts valid only');
select tests.ok((select j->>'tier' from r1) = 'Bronze III', 'tier returned');
select tests.ok((select xp from public.ranks where user_id = auth.uid() and exercise_id = 'squat') = 26, 'ranks row created by server');
select tests.ok((select xp from public.workout_sessions where id = '44444444-4444-4444-4444-444444444444') = 26, 'session XP recorded');
select tests.throws($$select public.finish_session('44444444-4444-4444-4444-444444444444')$$, 'finishing twice is refused (no double XP)');
select tests.throws($$insert into public.rep_events (session_id, rep_no, valid, form_score) values ('44444444-4444-4444-4444-444444444444', 5, true, 1)$$, 'no reps after finish');

-- ===== XP accumulates and tier updates =====
insert into public.workout_sessions (id, exercise_id) values ('55555555-5555-5555-5555-555555555555', 'squat');
insert into public.rep_events (session_id, rep_no, valid, form_score)
  select '55555555-5555-5555-5555-555555555555', g, true, 1.0 from generate_series(1, 25) g;
reset role;
update public.workout_sessions set started_at = now() - interval '60 seconds' where id = '55555555-5555-5555-5555-555555555555';
set role authenticated;
select tests.as_user(:A);
select tests.ok((public.finish_session('55555555-5555-5555-5555-555555555555')->>'tier') = 'Bronze II', '26 + 250 = 276 XP -> Bronze II');
select tests.ok((select xp from public.ranks where user_id = auth.uid() and exercise_id = 'squat') = 276, 'XP adds up across sessions');

-- ===== scripted upload is capped by elapsed time =====
insert into public.workout_sessions (id, exercise_id) values ('66666666-6666-6666-6666-666666666666', 'pushup');
insert into public.rep_events (session_id, rep_no, valid, form_score)
  select '66666666-6666-6666-6666-666666666666', g, true, 1.0 from generate_series(1, 500) g;
reset role;
update public.workout_sessions set started_at = now() - interval '8 seconds' where id = '66666666-6666-6666-6666-666666666666';
set role authenticated;
select tests.as_user(:A);
create temp table r2 as select public.finish_session('66666666-6666-6666-6666-666666666666') as j;
select tests.ok((select (j->>'valid_reps')::int from r2) between 9 and 11, '500 reps in ~8 s capped to ~10 (0.8 s per rep)');
select tests.ok((select (j->>'capped')::boolean from r2), 'capped flag set');

-- ===== an empty session gives 0, not an error =====
insert into public.workout_sessions (id, exercise_id) values ('77777777-7777-7777-7777-777777777777', 'plank');
select tests.ok((public.finish_session('77777777-7777-7777-7777-777777777777')->>'xp_gained')::int = 0, 'empty session = 0 XP');

-- ===== is_friend only answers about the caller =====
select tests.ok(public.is_friend(auth.uid(), :B), 'A asks about own friend B: true');
select tests.as_user(:C);
select tests.ok(not public.is_friend(:A, :B), 'C asking about A and B gets false');
reset role;
set role anon;
select tests.throws($$select public.is_friend('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')$$, 'anon cannot call is_friend');
select tests.throws($$select public.finish_session('44444444-4444-4444-4444-444444444444')$$, 'anon cannot call finish_session');

-- ===== profile_cards: name + avatar of self and friends only =====
select tests.throws($$select * from public.profile_cards$$, 'anon cannot read profile_cards');
reset role;
set role authenticated;
select tests.as_user(:A);
select tests.ok((select count(*) from public.profile_cards) = 2, 'A sees own card + friend B');
select tests.ok((select display_name from public.profile_cards where id = :B) = 'aman', 'friend name visible');
select tests.as_user(:C);
select tests.ok((select count(*) from public.profile_cards) = 1, 'stranger C sees only own card');
reset role;
select tests.ok((
  select array_agg(column_name::text order by ordinal_position) from information_schema.columns
  where table_schema = 'public' and table_name = 'profile_cards'
) = array['id', 'display_name', 'avatar_url', 'online'], 'profile_cards exposes only id, name, avatar, online');
