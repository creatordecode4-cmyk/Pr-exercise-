-- Users created before the profiles table existed get a profile; existing profiles are untouched; re-run is a no-op.
reset role;
do $$
declare
  a uuid := 'f1000000-0000-4000-8000-000000000001';
  b uuid := 'f1000000-0000-4000-8000-000000000002';
  c uuid := 'f1000000-0000-4000-8000-000000000003';
  kept text;
begin
  -- Simulate "signed in before setup": users exist, their profiles do not.
  alter table auth.users disable trigger on_auth_user_created;
  insert into auth.users (id, email, raw_user_meta_data) values
    (a, 'sam@x.co', '{"full_name":"Sam Lee","avatar_url":"https://x/a.png"}'),
    (b, 'sam2@x.co', '{"name":"Sam Lee"}'),
    (c, 'keep@x.co', '{}');
  alter table auth.users enable trigger on_auth_user_created;
  insert into public.profiles (id, display_name, username) values (c, 'Already Here', 'alreadyhere');

  perform tests.ok(public.backfill_profiles() >= 2, 'backfill creates the missing profiles');
  perform tests.ok((select display_name from public.profiles where id = a) = 'Sam Lee', 'name from full_name');
  perform tests.ok((select avatar_url from public.profiles where id = a) = 'https://x/a.png', 'avatar copied');
  perform tests.ok((select display_name from public.profiles where id = b) = 'Sam Lee', 'name from name');
  perform tests.ok((select count(distinct username) from public.profiles where id in (a, b)) = 2, 'same name, unique usernames');
  select display_name into kept from public.profiles where id = c;
  perform tests.ok(kept = 'Already Here', 'existing profile untouched');
  perform tests.ok(public.backfill_profiles() = 0, 'second run does nothing');
  perform tests.ok(not has_function_privilege('authenticated', 'public.backfill_profiles()', 'execute'), 'app users cannot call it');
end $$;
