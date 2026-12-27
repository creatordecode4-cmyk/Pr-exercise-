-- Saved answers (@pr/data saveAnswers): a user reads and writes only their own row.
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('0c000000-0000-4000-8000-000000000001', 'ans1@example.com', '{"name":"Ans One"}'),
  ('0c000000-0000-4000-8000-000000000002', 'ans2@example.com', '{"name":"Ans Two"}');
select tests.ok((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass), 'RLS is on for profiles');
set role authenticated;
select tests.as_user('0c000000-0000-4000-8000-000000000001');
select tests.ok((select answers_at is null and training_days is null from public.profiles where id = '0c000000-0000-4000-8000-000000000001'), 'new account: not answered yet');
select tests.ok(tests.affected($$update public.profiles set goal = 'get_fit', level = 'beginner', training_days = 4, answers_at = now()
  where id = '0c000000-0000-4000-8000-000000000001'$$) = 1, 'own answers saved');
select tests.throws($$update public.profiles set training_days = 2 where id = '0c000000-0000-4000-8000-000000000001'$$, '3 days at least');
select tests.throws($$update public.profiles set training_days = 8 where id = '0c000000-0000-4000-8000-000000000001'$$, '7 days at most');
select tests.ok(tests.affected($$update public.profiles set training_days = 5, answers_at = now() where id = '0c000000-0000-4000-8000-000000000002'$$) = 0, 'cannot write another user''s answers');
select tests.as_user('0c000000-0000-4000-8000-000000000002');
select tests.ok((select count(*) from public.profiles where id = '0c000000-0000-4000-8000-000000000001') = 0, 'cannot read another user''s answers');
set role anon;
select tests.as_user(null);
select tests.ok((select count(*) from public.profiles) = 0, 'signed out: sees no answers');
reset role;
select tests.ok((select training_days is null and answers_at is null from public.profiles where id = '0c000000-0000-4000-8000-000000000002'), 'other user unchanged');
select tests.ok((select training_days = 4 from public.profiles where id = '0c000000-0000-4000-8000-000000000001'), 'answers kept');
