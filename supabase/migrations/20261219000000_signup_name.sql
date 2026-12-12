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
