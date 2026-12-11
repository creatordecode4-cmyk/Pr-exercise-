-- Phase 7: food photo scan + meal logging.
-- food_scans rows are written only by the food-scan edge function (service role), so the app
-- cannot fake a scan or delete rows to reset its rate limit. Meals are logged through log_meal().

-- ---------- food_scans ----------

-- The photo is stored only when the user opts in; otherwise image_path stays null.
alter table public.food_scans alter column image_path drop not null;
create index on public.food_scans (user_id, created_at desc);

drop policy "own rows" on public.food_scans;
revoke insert, update, delete on public.food_scans from anon, authenticated;
create policy "own scans read" on public.food_scans for select to authenticated
  using (user_id = (select auth.uid()));

/** Per-user scan limits. Failed scans count too: the expensive part is the model call. */
create or replace function public.claim_food_scan(p_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  scan uuid;
begin
  if p_user is null then raise exception 'no user'; end if;
  -- One claim at a time per user, so two parallel requests can't both slip under the limit.
  perform pg_advisory_xact_lock(hashtext('food_scan:' || p_user::text));
  if (select count(*) from public.food_scans
      where user_id = p_user and created_at > now() - interval '1 minute') >= 3
     or (select count(*) from public.food_scans
      where user_id = p_user and created_at > now() - interval '1 day') >= 30 then
    raise exception 'rate_limited';
  end if;
  insert into public.food_scans (user_id, status) values (p_user, 'pending') returning id into scan;
  return scan;
end $$;
revoke all on function public.claim_food_scan(uuid) from public, anon, authenticated;
grant execute on function public.claim_food_scan(uuid) to service_role;

-- ---------- meals ----------

/**
 * Logs one meal with its items in a single transaction. Optionally links the scan it came from.
 * Security definer so the app needs no write access to food_scans; every row is pinned to auth.uid().
 */
create or replace function public.log_meal(p_label text, p_items jsonb, p_scan uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  meal uuid;
  it jsonb;
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_label not in ('breakfast', 'lunch', 'dinner', 'snack') then raise exception 'bad label'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'between 1 and 30 items';
  end if;
  if p_scan is not null and not exists (
    select 1 from public.food_scans where id = p_scan and user_id = me and meal_id is null
  ) then
    raise exception 'scan not found';
  end if;

  insert into public.meals (user_id, label) values (me, p_label) returning id into meal;
  for it in select * from jsonb_array_elements(p_items) loop
    -- Column checks (length, >= 0, numeric precision) reject bad values and roll back the whole meal.
    insert into public.meal_items (meal_id, name, grams, kcal, protein_g, carbs_g, fat_g)
    values (meal, it->>'name', (it->>'grams')::numeric, (it->>'kcal')::numeric,
            (it->>'protein_g')::numeric, (it->>'carbs_g')::numeric, (it->>'fat_g')::numeric);
  end loop;
  if p_scan is not null then
    update public.food_scans set meal_id = meal where id = p_scan;
  end if;
  return meal;
end $$;
revoke all on function public.log_meal(text, jsonb, uuid) from public, anon;
grant execute on function public.log_meal(text, jsonb, uuid) to authenticated;

-- ---------- photo storage (opt-in only) ----------

-- Private bucket; the edge function writes `<user id>/<scan id>.<ext>`, the owner can read and delete.
-- Guarded so the plain-Postgres test database (no storage schema) can still run this migration.
do $do$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('food-photos', 'food-photos', false)
      on conflict (id) do nothing;
    execute $p$create policy "own food photos read" on storage.objects for select to authenticated
      using (bucket_id = 'food-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "own food photos delete" on storage.objects for delete to authenticated
      using (bucket_id = 'food-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  end if;
end
$do$;
