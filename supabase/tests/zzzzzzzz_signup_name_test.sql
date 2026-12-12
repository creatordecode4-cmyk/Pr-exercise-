-- Web sign-up: metadata `name` becomes the display name in the one profiles table.
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'priya.k@example.com', '{"name": "Priya Kapoor"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'blank@example.com', '{"name": "   "}'),
  ('00000000-0000-0000-0000-0000000000e3', 'g@example.com', '{"full_name": "Google Name", "name": "Other"}');
select tests.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000e1') = 'Priya Kapoor', 'web sign-up name used');
select tests.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000e2') = 'blank', 'blank name falls back to email prefix');
select tests.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000e3') = 'Google Name', 'Google full_name still wins');
select tests.ok((select count(*) from public.profiles where id::text like '00000000-0000-0000-0000-0000000000e%') = 3, 'one profiles row per new user');
