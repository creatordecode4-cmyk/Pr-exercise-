-- Phase 4: anti-cheat flags and upload limits. Runs after xp_test.sql.
\set A '''00000000-0000-0000-0000-00000000000a'''

set role authenticated;
select tests.as_user(:A);
insert into public.workout_sessions (id, exercise_id) values ('88888888-8888-8888-8888-888888888888', 'pushup');

-- ===== upload limits =====
select tests.throws($$insert into public.rep_events (session_id, rep_no, valid, form_score, angles)
  values ('88888888-8888-8888-8888-888888888888', 1, true, 1, jsonb_build_object('x', repeat('a', 2000)))$$, 'oversized angles refused');
select tests.throws($$insert into public.rep_events (session_id, rep_no, valid, form_score)
  values ('88888888-8888-8888-8888-888888888888', 1001, true, 1)$$, 'rep_no over 1000 refused');
insert into public.rep_events (session_id, rep_no, valid, form_score, angles) values
  ('88888888-8888-8888-8888-888888888888', 1, true, 1, '{"elbow_min": 84.2}');
-- the app's retry path: same rep again is ignored, not an error, not a duplicate
insert into public.rep_events (session_id, rep_no, valid, form_score) values
  ('88888888-8888-8888-8888-888888888888', 1, true, 1) on conflict do nothing;
select tests.ok((select count(*) from public.rep_events where session_id = '88888888-8888-8888-8888-888888888888') = 1, 'retry upload does not duplicate reps');

-- ===== flag validation =====
select tests.throws($$select public.finish_session('88888888-8888-8888-8888-888888888888', '[1]')$$, 'flags must be an object');
select tests.throws($$select public.finish_session('88888888-8888-8888-8888-888888888888', '{"xp": 9999}')$$, 'unknown flag refused');
select tests.throws($$select public.finish_session('88888888-8888-8888-8888-888888888888', '{"pose_jump": "lots"}')$$, 'count flag must be a number');
select tests.throws($$select public.finish_session('88888888-8888-8888-8888-888888888888', '{"pose_jump": -1}')$$, 'count flag not negative');
select tests.throws($$select public.finish_session('88888888-8888-8888-8888-888888888888', '{"identical_timing": 1}')$$, 'timing flag must be boolean');
select tests.ok((select ended_at is null from public.workout_sessions where id = '88888888-8888-8888-8888-888888888888'), 'refused flags leave the session open');

reset role;
update public.workout_sessions set started_at = now() - interval '30 seconds' where id = '88888888-8888-8888-8888-888888888888';
set role authenticated;
select tests.as_user(:A);
select tests.ok((public.finish_session('88888888-8888-8888-8888-888888888888',
  '{"out_of_frame": 1, "low_confidence": 0, "pose_jump": 2, "identical_timing": true}')->>'xp_gained')::int = 10, 'flags do not change XP (client-reported)');
select tests.ok((select integrity_flags->>'pose_jump' from public.workout_sessions where id = '88888888-8888-8888-8888-888888888888') = '2', 'flags stored on the session');
select tests.throws($$update public.workout_sessions set integrity_flags = '{}'$$, 'client cannot clear stored flags');

-- old one-argument call still works (flags default to {})
insert into public.workout_sessions (id, exercise_id) values ('99999999-9999-9999-9999-999999999999', 'pushup');
select tests.ok((public.finish_session('99999999-9999-9999-9999-999999999999')->>'xp_gained')::int = 0, 'call without flags still works');
reset role;
