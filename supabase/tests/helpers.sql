-- Test helpers shared by *_test.sql. Run once before the test files.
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

