-- Phase 9: launch readiness. Runs last: it deletes user A at the end.
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''

reset role;
-- ===== security pass: RLS is on for every table in public =====
select tests.ok(not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
  'RLS enabled on every public table: ' || coalesce((select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity), 'none missing'));
-- Server-only tables: no client privileges at all.
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated')
    and table_name in ('notification_queue', 'app_events', 'event_quota', 'feedback')),
  'queue, events, quota and feedback: no anon/authenticated grants');
select tests.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'app_events'
  and column_name ~ 'user|device|ip|email'), 'app_events has no user, device, ip or email column');
update public.battles set created_at = created_at - interval '2 days';  -- daily challenge limit from earlier tests

set role authenticated;
-- ===== age gate =====
select tests.as_user(:A);
select tests.throws($$update public.profiles set age = 15 where id = auth.uid()$$, 'age 15 refused');
select tests.ok(tests.affected($$update public.profiles set age = 16 where id = auth.uid()$$) = 1, 'age 16 accepted');

-- ===== notification settings =====
select tests.ok(tests.affected($$insert into public.notification_prefs (weekly_summary, quiet_start, quiet_end, tz) values (false, 23, 7, 'Asia/Kolkata')$$) = 1,
  'A saves own settings');
select tests.throws($$update public.notification_prefs set tz = 'Mars/Olympus' where user_id = auth.uid()$$, 'unknown time zone refused');
select tests.throws($$update public.notification_prefs set quiet_start = 24 where user_id = auth.uid()$$, 'quiet hour 24 refused');
select tests.throws(format('insert into public.notification_prefs (user_id) values (%L)', :B), 'A cannot write settings for B');
select tests.as_user(:B);
select tests.ok((select count(*) from public.notification_prefs) = 0, 'B cannot read A''s settings');

-- ===== push tokens =====
select tests.as_user(:A);
select public.register_push_token('ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]');
select tests.throws($$select public.register_push_token('https://evil.example/x')$$, 'not an Expo token: refused');
select tests.throws($$insert into public.push_tokens (token, user_id) values ('ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]', auth.uid())$$, 'no direct token insert');
select tests.as_user(:B);
select public.register_push_token('ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]');
select tests.ok((select count(*) from public.push_tokens) = 1, 'B sees only own token');
select tests.throws($$select * from public.notification_queue$$, 'client cannot read the queue');

-- ===== battle events queue pushes =====
select public.send_live_challenge(:A, 'pushup', 30) as l \gset
select tests.as_user(:A);
select public.respond_challenge(:'l', true);
reset role;
select tests.ok((select count(*) = 1 from public.notification_queue where battle_id = :'l' and user_id = :A and kind = 'challenge_received'),
  'live invite queues "challenge received" for A');
select tests.ok((select count(*) = 1 from public.notification_queue where battle_id = :'l' and user_id = :B and kind = 'challenge_accepted'),
  'accept queues "challenge accepted" for B');
select tests.ok((select not (data ? 'name') and data ->> 'exercise' is not null from public.notification_queue where battle_id = :'l' limit 1),
  'push data has the exercise, no names');
update public.battles set status = 'flagged' where id = :'l';
select tests.ok((select count(*) from public.notification_queue where battle_id = :'l' and kind = 'result_ready') = 0, 'flagged: no result push yet');
update public.battles set status = 'done' where id = :'l';
select tests.ok((select count(*) from public.notification_queue where battle_id = :'l' and kind = 'result_ready') = 2, 'done: result push for both players');

-- ===== sender: claim + weekly summary =====
set role authenticated;
select tests.throws($$select public.claim_notifications(10)$$, 'app cannot claim notifications');
select tests.throws($$select public.queue_weekly_summaries()$$, 'app cannot queue summaries');
set role service_role;
select count(*) as due from public.notification_queue where sent_at is null \gset
select tests.ok(public.queue_weekly_summaries() = 1, 'weekly: only B (has a token, A turned it off)');
select public.claim_notifications(100) as claimed \gset
select tests.ok(jsonb_array_length(:'claimed') = :due + 1, 'claim returns every due row (earlier tests'' battles + this weekly one)');
select tests.ok((select bool_and(e ? 'tokens' and e ? 'prefs') from jsonb_array_elements(:'claimed') e), 'each row carries tokens + prefs');
select tests.ok((select e -> 'prefs' ->> 'tz' from jsonb_array_elements(:'claimed') e where (e -> 'data' ->> 'battle') = :'l' and e ->> 'kind' = 'challenge_received') = 'Asia/Kolkata',
  'A''s time zone reaches the sender');
select tests.ok(jsonb_array_length(public.claim_notifications(100)) = 0, 'claimed rows are not handed out twice');

-- ===== analytics + errors =====
set role authenticated;
select tests.as_user(:A);
select tests.ok(public.log_event('event', 'set.finished', '{"exercise":"pushup","reps":12,"live":false}', '1.0.0', 'android'), 'plain event stored');
select tests.throws($$select public.log_event('error', 'crash', '{"message":"fail for rohan@example.com"}')$$, 'email in props refused');
select tests.throws($$select public.log_event('error', 'crash', '{"message":"row 00000000-0000-0000-0000-00000000000a"}')$$, 'uuid in props refused');
select tests.throws($$select public.log_event('event', 'x', '{"phone":"+91 98765 43210"}')$$, 'phone number refused');
select tests.throws($$select public.log_event('event', 'x', '{"nested":{"a":1}}')$$, 'nested object refused');
select tests.throws($$select public.log_event('event', 'Bad Name!', '{}')$$, 'bad event name refused');
select tests.throws($$select public.log_event('event', 'x', '{"a":1,"b":1,"c":1,"d":1,"e":1,"f":1,"g":1,"h":1,"i":1}')$$, '9 props refused');
select tests.throws($$select * from public.app_events$$, 'app cannot read events');
reset role;
update public.event_quota set n = 199 where user_id = :A;
set role authenticated;
select tests.ok(public.log_event('event', 'one.more') = false, 'over 200 a day: dropped quietly, no error');
reset role;
select tests.ok((select count(*) from public.app_events) = 1 and (select created_at = date_trunc('hour', created_at) from public.app_events limit 1),
  'only the valid event stored, time rounded to the hour');
set role anon;
select tests.throws($$select public.log_event('event', 'x')$$, 'signed-out: no events');

-- ===== feedback =====
set role authenticated;
select tests.as_user(:A);
select public.send_feedback('Love the battles ' || g) from generate_series(1, 5) g;
select tests.throws($$select public.send_feedback('sixth')$$, 'feedback: 5 a day');
select tests.throws($$select public.send_feedback('   ')$$, 'empty feedback refused');
select tests.throws($$select * from public.feedback$$, 'app cannot read feedback table');

-- ===== delete account: auth.users row goes, every row that points at the user goes =====
reset role;
create function tests.rows_for(u uuid) returns bigint language plpgsql as $$
declare r record; total bigint := 0; k bigint;
begin
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
      and c.connamespace = 'public'::regnamespace
  loop
    execute format('select count(*) from %s where %I = %L', r.tbl, r.col, u) into k;
    total := total + k;
  end loop;
  return total;
end $$;
select count(*) as a_sessions from public.workout_sessions where user_id = :A \gset
select tests.ok(tests.rows_for(:A) > 20 and :a_sessions > 0, 'A has rows across tables before deletion');
delete from auth.users where id = :A;
select tests.ok(tests.rows_for(:A) = 0, 'after deletion: no row anywhere points at A');
select tests.ok(not exists (select 1 from public.rep_events r join public.workout_sessions s on s.id = r.session_id where s.user_id = :A)
  and (select count(*) from public.rep_events) > 0, 'A''s rep events gone (others'' kept)');
select tests.ok(exists (select 1 from public.profiles where id = :B), 'B is untouched');
