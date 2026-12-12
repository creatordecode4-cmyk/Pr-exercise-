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
