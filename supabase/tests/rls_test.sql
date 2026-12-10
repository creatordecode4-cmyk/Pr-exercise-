-- RLS tests. Run via ./run.sh. Any failure raises and stops the run.
create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL - %', msg; end if;
  raise notice 'ok - %', msg;
end $$;
create function tests.throws(q text, msg text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FAIL - % (expected an error, got none)', msg;
exception when others then
  if sqlerrm like 'FAIL - %' then raise; end if;
  raise notice 'ok - % (%)', msg, sqlerrm;
end $$;
create function tests.affected(q text) returns int language plpgsql as $$
declare n int; begin execute q; get diagnostics n = row_count; return n; end $$;
create function tests.as_user(id text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(id, ''), false); end $$;
grant execute on all functions in schema tests to anon, authenticated;

-- A and B will be friends, C is a stranger.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'rohan@example.com', '{"full_name":"Rohan"}'),
  ('00000000-0000-0000-0000-00000000000b', 'aman@example.com', '{}'),
  ('00000000-0000-0000-0000-00000000000c', 'stranger@example.com', '{}');

select tests.ok((select count(*) from public.profiles) = 3, 'sign-up trigger creates one profile per user');
select tests.ok((select display_name from public.profiles where id::text like '%a') = 'Rohan', 'display name from Google full_name');
select tests.ok((select display_name from public.profiles where id::text like '%b') = 'aman', 'display name falls back to email name');
select tests.ok((select count(*) from public.exercises) = 6, '6 exercises seeded');

-- anon sees nothing
set role anon;
select tests.ok((select count(*) from public.profiles) = 0, 'anon reads no profiles');
select tests.ok((select count(*) from public.exercises) = 0, 'anon reads no exercises');
reset role;

-- ===== as A =====
set role authenticated;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.ok((select count(*) from public.profiles) = 1, 'A reads only own profile');
select tests.ok(tests.affected($$update public.profiles set goal = 'build_muscle', weight_kg = 78.4, height_cm = 175, age = 24, level = 'beginner', onboarded_at = now() where id = auth.uid()$$) = 1, 'A completes onboarding');
select tests.throws($$update public.profiles set weight_kg = 9000 where id = auth.uid()$$, 'CHECK rejects weight 9000');
select tests.ok(tests.affected($$update public.profiles set display_name = 'hacked' where id::text like '%b'$$) = 0, 'A cannot update B profile');
select tests.throws($$insert into public.exercises values ('x','X','Push','Easy','x','reps')$$, 'A cannot write exercises');
select tests.throws($$insert into public.profiles (id) values ('00000000-0000-0000-0000-0000000000ff')$$, 'A cannot insert profiles directly');

insert into public.friendships (user_id, friend_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000b');
select tests.throws($$insert into public.friendships (user_id, friend_id, status) values (auth.uid(), '00000000-0000-0000-0000-00000000000c', 'accepted')$$, 'A cannot create an already-accepted friendship');
select tests.ok(tests.affected($$update public.friendships set status = 'accepted'$$) = 0, 'A cannot accept own request');
insert into public.ranks (exercise_id, xp, tier) values ('pushup', 2480, 'Gold II');
insert into public.workout_sessions (id, exercise_id) values ('11111111-1111-1111-1111-111111111111', 'pushup');
insert into public.rep_events (session_id, rep_no, valid, form_score) values ('11111111-1111-1111-1111-111111111111', 1, true, 0.9);
insert into public.meals (id, label) values ('22222222-2222-2222-2222-222222222222', 'lunch');
select tests.throws($$insert into public.battles (opponent_id, exercise_id) values ('00000000-0000-0000-0000-00000000000b', 'pushup')$$, 'A cannot challenge B before friendship is accepted');

-- ===== as B (friend once accepted) =====
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.throws($$update public.friendships set user_id = '00000000-0000-0000-0000-00000000000c'$$, 'B cannot rewrite who the friendship is with');
select tests.ok(tests.affected($$update public.friendships set status = 'accepted'$$) = 1, 'B accepts A request');
select tests.ok((select count(*) from public.ranks where user_id::text like '%a') = 1, 'friend B reads A rank');
select tests.ok((select count(*) from public.profiles) = 1, 'friend B still cannot read A profile');
select tests.ok((select count(*) from public.workout_sessions) = 0, 'friend B cannot read A sessions');
select tests.ok((select count(*) from public.rep_events) = 0, 'friend B cannot read A rep events');
select tests.throws($$insert into public.rep_events (session_id, rep_no, valid, form_score) values ('11111111-1111-1111-1111-111111111111', 2, true, 1)$$, 'B cannot add reps to A session');
select tests.ok(tests.affected($$update public.ranks set xp = 0$$) = 0, 'B cannot change A rank');

-- ===== A challenges B, and tries C =====
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.battles (id, opponent_id, exercise_id) values ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-00000000000b', 'pushup');
select tests.throws($$insert into public.battles (opponent_id, exercise_id) values ('00000000-0000-0000-0000-00000000000c', 'pushup')$$, 'A cannot challenge non-friend C');
select tests.throws($$insert into public.battles (challenger_id, opponent_id, exercise_id) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'pushup')$$, 'A cannot create a battle in B name');

select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.ok((select count(*) from public.battles) = 1, 'B sees the battle');
select tests.throws($$update public.battles set opponent_id = '00000000-0000-0000-0000-00000000000c'$$, 'B cannot swap the opponent');
select tests.ok(tests.affected($$update public.battles set status = 'accepted'$$) = 1, 'B accepts the battle');
insert into public.battle_results (battle_id, valid_reps, form_score, xp_awarded) values ('33333333-3333-3333-3333-333333333333', 34, 0.88, 30);
select tests.throws($$insert into public.battle_results (battle_id, user_id, valid_reps) values ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-00000000000a', 0)$$, 'B cannot write A result');

-- ===== as C (stranger) =====
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select tests.ok((select count(*) from public.ranks) = 0, 'stranger C cannot read A rank');
select tests.ok((select count(*) from public.battles) = 0, 'stranger C cannot read A-B battle');
select tests.ok((select count(*) from public.battle_results) = 0, 'stranger C cannot read battle results');
select tests.ok((select count(*) from public.meals) = 0, 'stranger C cannot read A meals');
select tests.throws($$insert into public.meal_items (meal_id, name, kcal) values ('22222222-2222-2222-2222-222222222222', 'roti', 100)$$, 'C cannot add items to A meal');
select tests.throws($$insert into public.ranks (user_id, exercise_id, xp) values ('00000000-0000-0000-0000-00000000000a', 'squat', 99999)$$, 'C cannot write a rank for A');
select tests.throws($$insert into public.battle_results (battle_id, valid_reps) values ('33333333-3333-3333-3333-333333333333', 99)$$, 'C cannot join a battle result');
select tests.ok(tests.affected($$delete from public.friendships$$) = 0, 'C cannot delete A-B friendship');
reset role;

-- every public table has RLS on
select tests.ok(not exists (
  select 1 from pg_tables where schemaname = 'public' and not rowsecurity
), 'RLS enabled on every public table');
