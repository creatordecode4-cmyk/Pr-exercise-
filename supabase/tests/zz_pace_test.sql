-- Phase 5: Your Pace tables. Runs after the other tests (A, B friends; C stranger).
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''

reset role;
select tests.ok(not exists (select 1 from information_schema.columns
  where table_schema = 'public' and table_name in ('transformation_plans', 'daily_tasks') and column_name in ('days', 'day')),
  'no fixed-length plan columns (days / day N) left');

set role authenticated;
select tests.as_user(:A);
insert into public.transformation_plans (id, pace, equipment, loads, week_start)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'steady', '{}', '{"pushup": 5, "squat": 10}', '2026-12-07');
select tests.throws($$insert into public.transformation_plans (pace) values ('steady')$$, 'one plan per user');
select tests.throws($$update public.transformation_plans set pace = 'insane'$$, 'pace must be slow / steady / fast');
select tests.throws($$update public.transformation_plans set equipment = '{rocket}'$$, 'unknown equipment refused');
select tests.throws($$update public.transformation_plans set stage = 9$$, 'stage 0..4 only');
select tests.throws($$update public.transformation_plans set loads = '[1]'$$, 'loads must be an object');
select tests.throws($$update public.transformation_plans set pauses = jsonb_build_array(repeat('x', 5000))$$, 'pauses size capped');
update public.transformation_plans set pauses = '[{"from": "2026-12-08", "to": null}]';
select tests.ok((select pauses->0->>'from' from public.transformation_plans) = '2026-12-08', 'pause stored');

insert into public.daily_tasks (plan_id, on_date, title, kind, tasks) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '2026-12-07', 'Day A', 'test', '[{"exerciseId": "squat", "sets": 1, "target": 1, "unit": "reps", "max": true}]');
select tests.throws($$insert into public.daily_tasks (plan_id, on_date, title) values ('aaaaaaaa-0000-0000-0000-000000000001', '2026-12-07', 'dup')$$, 'one planned day per date');
select tests.throws($$insert into public.daily_tasks (plan_id, on_date, title, kind) values ('aaaaaaaa-0000-0000-0000-000000000001', '2026-12-09', 'x', 'party')$$, 'kind train / test only');

select tests.as_user(:B);
select tests.ok((select count(*) from public.transformation_plans) = 0, 'friend B cannot read A plan');
select tests.ok((select count(*) from public.daily_tasks) = 0, 'friend B cannot read A days');
select tests.throws($$insert into public.daily_tasks (plan_id, on_date, title) values ('aaaaaaaa-0000-0000-0000-000000000001', '2026-12-10', 'sneak')$$, 'B cannot add days to A plan');

-- form_avg is filled by finish_session
select tests.as_user(:A);
insert into public.workout_sessions (id, exercise_id) values ('bbbbbbbb-0000-0000-0000-000000000001', 'squat');
insert into public.rep_events (session_id, rep_no, valid, form_score) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 1, true, 0.8), ('bbbbbbbb-0000-0000-0000-000000000001', 2, true, 0.6),
  ('bbbbbbbb-0000-0000-0000-000000000001', 3, false, 0.1);
reset role;
update public.workout_sessions set started_at = now() - interval '30 seconds' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
set role authenticated;
select tests.as_user(:A);
select public.finish_session('bbbbbbbb-0000-0000-0000-000000000001');
select tests.ok((select abs(form_avg - 0.7) < 0.001 from public.workout_sessions where id = 'bbbbbbbb-0000-0000-0000-000000000001'), 'form_avg = mean form of valid reps');
select tests.throws($$update public.workout_sessions set form_avg = 1$$, 'client cannot set form_avg');
reset role;
