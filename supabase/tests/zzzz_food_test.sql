-- Phase 7: food scans + meal logging. A owns things; C is a stranger.
\set A '''00000000-0000-0000-0000-00000000000a'''
\set C '''00000000-0000-0000-0000-00000000000c'''
reset role;
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

-- ===== the app cannot touch food_scans directly =====
set role authenticated;
select tests.as_user(:A);
select tests.throws($$insert into public.food_scans (status) values ('done')$$, 'app cannot insert a scan (only the server can)');
select tests.throws($$select public.claim_food_scan(auth.uid())$$, 'app cannot claim scans itself');
reset role;

-- ===== rate limit (service role = the edge function) =====
set role service_role;
select public.claim_food_scan(:A) from generate_series(1, 3);
select tests.throws($$select public.claim_food_scan('00000000-0000-0000-0000-00000000000a')$$, 'a 4th scan in one minute is refused');
reset role;
-- Age them past the per-minute window, fill the day up to 30.
update public.food_scans set created_at = now() - interval '2 minutes';
insert into public.food_scans (user_id, status, created_at)
  select :A, 'failed', now() - interval '2 hours' from generate_series(1, 27);
set role service_role;
select tests.throws($$select public.claim_food_scan('00000000-0000-0000-0000-00000000000a')$$, '31st scan in a day is refused (failed ones count)');
select tests.ok(public.claim_food_scan(:C) is not null, 'the limit is per user: C can still scan');
reset role;
update public.food_scans set created_at = now() - interval '25 hours' where user_id = :A;
set role service_role;
select tests.ok(public.claim_food_scan(:A) is not null, 'limit resets after a day');
reset role;

-- A server-finished scan to link.
update public.food_scans set status = 'done', result = '{"items":[]}'
  where id = (select id from public.food_scans where user_id = :A order by created_at desc limit 1)
  returning id as scan_a \gset
select id as scan_c from public.food_scans where user_id = :C limit 1 \gset

-- ===== log_meal =====
set role authenticated;
select tests.as_user(:A);
select tests.ok((select count(*) from public.food_scans) = 31, 'A reads own scans only');
select tests.throws($$update public.food_scans set status = 'done'$$, 'app cannot update scans');
select tests.throws($$delete from public.food_scans$$, 'app cannot delete scans (rate limit stays honest)');

select public.log_meal('lunch',
  '[{"name":"Dal tadka","grams":150,"kcal":180,"protein_g":9,"carbs_g":22,"fat_g":6},
    {"name":"Roti x2","grams":76,"kcal":220,"protein_g":7,"carbs_g":44,"fat_g":2}]', :'scan_a') as meal \gset
select tests.ok((select count(*) from public.meal_items where meal_id = :'meal') = 2, 'meal logged with its items');
select tests.ok((select sum(kcal) from public.meal_items where meal_id = :'meal') = 400, 'item values stored');
select tests.ok((select meal_id from public.food_scans where id = :'scan_a') = :'meal', 'scan linked to the meal');
select tests.throws(format($$select public.log_meal('lunch', '[{"name":"x","kcal":1}]', %L)$$, :'scan_a'), 'a scan links to one meal only');
select tests.throws(format($$select public.log_meal('lunch', '[{"name":"x","kcal":1}]', %L)$$, :'scan_c'), 'cannot link someone else''s scan');
select tests.throws($$select public.log_meal('brunch', '[{"name":"x","kcal":1}]')$$, 'bad label refused');
select tests.throws($$select public.log_meal('snack', '[]')$$, 'empty meal refused');
select tests.throws($$select public.log_meal('snack', '{"name":"x"}')$$, 'items must be a list');

-- Bad item rolls back the whole meal.
select count(*) as before from public.meals \gset
select tests.throws($$select public.log_meal('snack', '[{"name":"ok","kcal":10},{"name":"bad","kcal":-1}]')$$, 'negative kcal refused');
select tests.throws($$select public.log_meal('snack', '[{"name":"no kcal"}]')$$, 'kcal is required');
select tests.throws(format($$select public.log_meal('snack', %L)$$, jsonb_build_array(jsonb_build_object('name', repeat('x', 81), 'kcal', 1))), 'long name refused');
select tests.ok((select count(*) from public.meals) = :before, 'failed logs leave no half meals');

-- Stranger C sees none of it.
select tests.as_user(:C);
select tests.ok((select count(*) from public.meals where id = :'meal') = 0, 'C cannot read A meal');
select tests.ok((select count(*) from public.meal_items where meal_id = :'meal') = 0, 'C cannot read A meal items');
select tests.ok((select count(*) from public.food_scans where user_id = :A) = 0, 'C cannot read A scans');
select tests.affected(format($$delete from public.meals where id = %L$$, :'meal')) as c_del \gset
select tests.ok(:c_del = 0, 'C cannot delete A meal');

-- A can delete own meal; the scan link clears.
select tests.as_user(:A);
select tests.ok(tests.affected(format($$delete from public.meals where id = %L$$, :'meal')) = 1, 'A deletes own meal');
select tests.ok((select meal_id from public.food_scans where id = :'scan_a') is null, 'scan unlinked when meal deleted');

select tests.as_user(null);
select tests.throws($$select public.log_meal('lunch', '[{"name":"x","kcal":1}]')$$, 'signed out cannot log');
reset role;
set role anon;
select tests.throws($$select public.log_meal('lunch', '[{"name":"x","kcal":1}]')$$, 'anon has no log_meal');
reset role;
