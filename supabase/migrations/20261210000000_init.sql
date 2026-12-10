-- PR Exercise: initial schema.
-- Security model:
--   * RLS on every table. Policies are for the `authenticated` role only; `anon` gets nothing.
--   * Users read/write only their own rows.
--   * Friends (accepted friendship, either direction) may READ each other's ranks and battle rows only.
-- Input limits mirror packages/core/profile.ts.

-- ---------- profiles ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 40),
  avatar_url text check (char_length(avatar_url) <= 500),
  goal text check (goal in ('lose_fat', 'build_muscle', 'get_fit')),
  level text check (level in ('beginner', 'intermediate', 'advanced')),
  weight_kg numeric(5, 1) check (weight_kg between 25 and 350),
  height_cm numeric(5, 1) check (height_cm between 100 and 250),
  age smallint check (age between 13 and 100),
  onboarded_at timestamptz,
  created_at timestamptz not null default now()
);

-- Create the profile row on sign-up (email or Google).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 40),
    left(new.raw_user_meta_data ->> 'avatar_url', 500)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- friendships ----------

create table public.friendships (
  user_id uuid not null references public.profiles (id) on delete cascade,   -- who asked
  friend_id uuid not null references public.profiles (id) on delete cascade, -- who was asked
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

-- ---------- helpers ----------

create or replace function public.is_friend(a uuid, b uuid)
returns boolean
language sql
stable
security definer -- reads friendships without tripping its own RLS (avoids policy recursion)
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.user_id = a and f.friend_id = b) or (f.user_id = b and f.friend_id = a))
  );
$$;

-- ---------- exercises (reference data, read-only for users) ----------

create table public.exercises (
  id text primary key,
  name text not null,
  muscle_group text not null check (muscle_group in ('Push', 'Pull', 'Legs', 'Core')),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  muscle text not null,
  unit text not null check (unit in ('reps', 'time'))
);

-- ---------- training ----------

create table public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  exercise_id text not null references public.exercises (id),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  valid_reps integer not null default 0 check (valid_reps >= 0),
  xp integer not null default 0 check (xp >= 0)
);
create index on public.workout_sessions (user_id, started_at desc);

create table public.rep_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.workout_sessions (id) on delete cascade,
  rep_no integer not null check (rep_no > 0),
  valid boolean not null,
  reason text check (char_length(reason) <= 200),
  form_score real not null check (form_score between 0 and 1),
  angles jsonb,
  created_at timestamptz not null default now(),
  unique (session_id, rep_no)
);

create table public.ranks (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  exercise_id text not null references public.exercises (id),
  xp integer not null default 0 check (xp >= 0),
  tier text not null default 'Bronze III',
  updated_at timestamptz not null default now(),
  primary key (user_id, exercise_id)
);

-- ---------- battles ----------

create table public.battles (
  id uuid primary key default gen_random_uuid(),
  challenger_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  opponent_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id text not null references public.exercises (id),
  duration_s integer not null default 60 check (duration_s between 10 and 600),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'done')),
  created_at timestamptz not null default now(),
  check (challenger_id <> opponent_id)
);
create index on public.battles (challenger_id);
create index on public.battles (opponent_id);

create table public.battle_results (
  battle_id uuid not null references public.battles (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  valid_reps integer not null check (valid_reps >= 0),
  form_score real check (form_score between 0 and 1),
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  created_at timestamptz not null default now(),
  primary key (battle_id, user_id)
);

-- ---------- transformation ----------

create table public.transformation_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  start_date date not null default current_date,
  days integer not null default 90 check (days between 1 and 365),
  goal_weight_kg numeric(5, 1) check (goal_weight_kg between 25 and 350),
  created_at timestamptz not null default now()
);

create table public.daily_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  plan_id uuid not null references public.transformation_plans (id) on delete cascade,
  day integer not null check (day > 0),
  title text not null check (char_length(title) <= 120),
  done boolean not null default false
);
create index on public.daily_tasks (plan_id, day);

-- ---------- food ----------

create table public.meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  label text not null check (label in ('breakfast', 'lunch', 'dinner', 'snack')),
  eaten_at timestamptz not null default now()
);
create index on public.meals (user_id, eaten_at desc);

create table public.meal_items (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references public.meals (id) on delete cascade,
  name text not null check (char_length(name) <= 80),
  grams numeric(6, 1) check (grams >= 0),
  kcal numeric(6, 1) not null check (kcal >= 0),
  protein_g numeric(5, 1) check (protein_g >= 0),
  carbs_g numeric(5, 1) check (carbs_g >= 0),
  fat_g numeric(5, 1) check (fat_g >= 0)
);

create table public.food_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  image_path text not null check (char_length(image_path) <= 500),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  result jsonb,
  meal_id uuid references public.meals (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------- row-level security ----------

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.exercises enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.rep_events enable row level security;
alter table public.ranks enable row level security;
alter table public.battles enable row level security;
alter table public.battle_results enable row level security;
alter table public.transformation_plans enable row level security;
alter table public.daily_tasks enable row level security;
alter table public.meals enable row level security;
alter table public.meal_items enable row level security;
alter table public.food_scans enable row level security;

-- profiles: own row only. Insert happens via the sign-up trigger, so no insert policy.
create policy "own profile read" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "own profile update" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- friendships: both sides see the row. Only the asker creates it (as pending);
-- only the asked side can accept it; either side can remove it.
create policy "friendship read" on public.friendships for select to authenticated
  using ((select auth.uid()) in (user_id, friend_id));
create policy "friendship request" on public.friendships for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending');
create policy "friendship accept" on public.friendships for update to authenticated
  using (friend_id = (select auth.uid())) with check (friend_id = (select auth.uid()));
create policy "friendship remove" on public.friendships for delete to authenticated
  using ((select auth.uid()) in (user_id, friend_id));

-- exercises: everyone signed in can read, nobody can write (service role / migrations only).
create policy "exercises read" on public.exercises for select to authenticated using (true);

-- Plain "own rows" tables.
create policy "own rows" on public.workout_sessions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.transformation_plans for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.meals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.food_scans for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.daily_tasks for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.transformation_plans p where p.id = plan_id and p.user_id = (select auth.uid()))
  );

-- Child rows: owned through their parent.
create policy "own rows via session" on public.rep_events for all to authenticated
  using (exists (select 1 from public.workout_sessions s where s.id = session_id and s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workout_sessions s where s.id = session_id and s.user_id = (select auth.uid())));
create policy "own rows via meal" on public.meal_items for all to authenticated
  using (exists (select 1 from public.meals m where m.id = meal_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.meals m where m.id = meal_id and m.user_id = (select auth.uid())));

-- ranks: own read/write, friends read.
create policy "ranks read own or friend" on public.ranks for select to authenticated
  using (user_id = (select auth.uid()) or public.is_friend((select auth.uid()), user_id));
create policy "ranks write own" on public.ranks for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "ranks update own" on public.ranks for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- battles: players and their friends read. Only challenge a friend. Players update (accept/finish).
create policy "battles read" on public.battles for select to authenticated
  using (
    (select auth.uid()) in (challenger_id, opponent_id)
    or public.is_friend((select auth.uid()), challenger_id)
    or public.is_friend((select auth.uid()), opponent_id)
  );
create policy "battles create" on public.battles for insert to authenticated
  with check (challenger_id = (select auth.uid()) and status = 'pending' and public.is_friend(challenger_id, opponent_id));
create policy "battles update" on public.battles for update to authenticated
  using ((select auth.uid()) in (challenger_id, opponent_id))
  with check ((select auth.uid()) in (challenger_id, opponent_id));

-- Column lock: the update policies above check WHO may update, not WHICH columns.
-- Without this, the asked side could rewrite user_id to any account and mark it accepted,
-- or a player could swap the opponent of a battle. Only `status` may change.
revoke update on public.friendships from anon, authenticated;
grant update (status) on public.friendships to authenticated;
revoke update on public.battles from anon, authenticated;
grant update (status) on public.battles to authenticated;

-- battle_results: each player writes only their own result, only for a battle they are in.
create policy "battle results read" on public.battle_results for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_friend((select auth.uid()), user_id)
    or exists (select 1 from public.battles b where b.id = battle_id and (select auth.uid()) in (b.challenger_id, b.opponent_id))
  );
create policy "battle results write own" on public.battle_results for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.battles b where b.id = battle_id and (select auth.uid()) in (b.challenger_id, b.opponent_id))
  );

-- ---------- seed ----------

insert into public.exercises (id, name, muscle_group, difficulty, muscle, unit) values
  ('pushup', 'Push-up', 'Push', 'Medium', 'chest', 'reps'),
  ('diamond_pushup', 'Diamond push-up', 'Push', 'Hard', 'triceps', 'reps'),
  ('pullup', 'Pull-up', 'Pull', 'Hard', 'back', 'reps'),
  ('squat', 'Squat', 'Legs', 'Easy', 'quads', 'reps'),
  ('plank', 'Plank', 'Core', 'Medium', 'core', 'time'),
  ('reverse_lunge', 'Reverse lunge', 'Legs', 'Medium', 'glutes', 'reps')
on conflict (id) do nothing;
