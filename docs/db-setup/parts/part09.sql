-- PR Exercise database setup: PART 09 of 09 (from old chunk 04). Paste the WHOLE file, then Run.
-- Last line must be: commit;   Run parts in order, each once.
begin;
create function public.send_feedback(p_body text, p_app_version text default null, p_platform text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if (select count(*) from public.feedback where user_id = me and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Feedback limit reached (5 a day). Thank you, try again tomorrow.' using errcode = 'P0001';
  end if;
  insert into public.feedback (user_id, body, app_version, platform) values (me, trim(p_body), p_app_version, p_platform);
end $$;
revoke all on function public.send_feedback(text, text, text) from public, anon;
grant execute on function public.send_feedback(text, text, text) to authenticated;
insert into supabase_migrations.schema_migrations (version, name) values ('20261218000000', 'launch');

-- ======================= 20261219000000_signup_name.sql =======================
-- Web sign-up sends the chosen name as user metadata `name` (Google sends `full_name`, and also `name`).
-- Same trigger and same profiles table as before; it now reads either key. Blank falls back to the email prefix.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  name text := left(coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(new.email, '@', 1)), 40);
begin
  insert into public.profiles (id, display_name, avatar_url, username)
  values (new.id, name, left(new.raw_user_meta_data ->> 'avatar_url', 500), public.new_username(name));
  return new;
end;
$$;
insert into supabase_migrations.schema_migrations (version, name) values ('20261219000000', 'signup_name');

-- ======================= 20261220000000_backfill_profiles.sql =======================
-- Users who signed in before the tables existed have an auth.users row but no profile (the trigger only
-- fires on new sign-ups), so the app shows "profile missing". Create the missing rows, same rules as the trigger.
-- Safe to run any number of times: it only fills gaps.
create or replace function public.backfill_profiles()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
  n integer := 0;
  name text;
begin
  -- One row at a time so new_username sees the usernames given earlier in this loop (no duplicates).
  for u in select a.id, a.email, a.raw_user_meta_data as meta from auth.users a
           where not exists (select 1 from public.profiles p where p.id = a.id) loop
    name := left(coalesce(nullif(trim(u.meta ->> 'full_name'), ''), nullif(trim(u.meta ->> 'name'), ''),
                          split_part(u.email, '@', 1)), 40);
    insert into public.profiles (id, display_name, avatar_url, username)
    values (u.id, name, left(u.meta ->> 'avatar_url', 500), public.new_username(name))
    on conflict (id) do nothing;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.backfill_profiles() from public, anon, authenticated;

select public.backfill_profiles();
insert into supabase_migrations.schema_migrations (version, name) values ('20261220000000', 'backfill_profiles');

commit;
