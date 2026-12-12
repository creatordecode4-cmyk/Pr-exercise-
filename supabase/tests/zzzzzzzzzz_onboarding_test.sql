-- Web + phone onboarding (@pr/data saveOnboarding) with the user's own session: plan upsert, then profile update.
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('0b000000-0000-4000-8000-000000000001', 'onb1@example.com', '{"name":"Onb One"}'),
  ('0b000000-0000-4000-8000-000000000002', 'onb2@example.com', '{"name":"Onb Two"}');
set role authenticated;
select tests.as_user('0b000000-0000-4000-8000-000000000001');
-- Same statements PostgREST runs for upsert(..., { onConflict: 'user_id' }) and update().eq('id', ...), run twice (retry is safe).
select tests.ok(tests.affected($$insert into public.transformation_plans (user_id, start_date, pace, equipment, loads)
  values ('0b000000-0000-4000-8000-000000000001', '2026-12-12', 'fast', '{pullup_bar}', '{"squat": 10}')
  on conflict (user_id) do update set pace = excluded.pace, equipment = excluded.equipment, loads = excluded.loads$$) = 1, 'own plan upsert');
select tests.ok(tests.affected($$insert into public.transformation_plans (user_id, start_date, pace, equipment, loads)
  values ('0b000000-0000-4000-8000-000000000001', '2026-12-12', 'slow', '{}', '{"squat": 8}')
  on conflict (user_id) do update set pace = excluded.pace, equipment = excluded.equipment, loads = excluded.loads$$) = 1, 'retry updates the same plan');
select tests.ok(tests.affected($$update public.profiles set goal = 'lose_fat', level = 'beginner', sex = 'female', weight_kg = 61.5,
  height_cm = 165, age = 24, onboarded_at = now() where id = '0b000000-0000-4000-8000-000000000001'$$) = 1, 'own onboarding saved, onboarded_at set');
select tests.throws($$update public.profiles set age = 15 where id = '0b000000-0000-4000-8000-000000000001'$$, '16+ enforced by the database too');
select tests.throws($$insert into public.transformation_plans (user_id, start_date, pace, equipment, loads)
  values ('0b000000-0000-4000-8000-000000000002', '2026-12-12', 'fast', '{}', '{}')$$, 'cannot create a plan for someone else');
select tests.ok(tests.affected($$update public.profiles set onboarded_at = now() where id = '0b000000-0000-4000-8000-000000000002'$$) = 0, 'cannot onboard someone else');
reset role;
select tests.ok((select count(*) from public.transformation_plans where user_id = '0b000000-0000-4000-8000-000000000001') = 1, 'one plan row');
select tests.ok((select onboarded_at is null from public.profiles where id = '0b000000-0000-4000-8000-000000000002'), 'other user still not onboarded');
